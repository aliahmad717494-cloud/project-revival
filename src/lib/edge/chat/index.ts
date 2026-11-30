// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — chat Edge Function.
// POST /chat, JWT required. Pipeline (Node handleChat, core subset):
//   policy gate -> idempotency -> KB -> local-action (price answers
//   from the cache) -> plan/Free gate -> API reservation -> provider
//   (keyed, max 3 attempts while budget remains) -> record -> referral
//   activation on the first counted message.
//
// HONEST GAPS IN THIS FUNCTION (see supabase/README.md):
// * NO local-model layer. Ollama cannot run on Supabase (no GPU, no
//   long-lived process). A request for it returns 501
//   `local_model_unavailable` — never a faked answer.
// * Policy gate ports ONLY the binding topic rules (dirty content,
//   illegal info, nauhas). The remaining Node policy rules (code,
//   longform, web-search, medical, legal/financial, length) are
//   Phase 3 — this function does NOT claim to enforce them.
// * Provider routing is keyed providers from Edge Function secrets
//   (Gemini, OpenAI-compatible, Groq) plus the Pollinations keyless
//   lane as a last resort. Keyless live chat has effectively never
//   succeeded on Node either — this port does not claim otherwise.
// * The translator/drafting/summarising helpers' uncharged provider
//   calls (audit §5.3 gap) are NOT ported — there is no such helper
//   in this function at all.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAuth } from "../_shared/auth.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import { apiCallLimitMessage, classifyPolicy, MAX_MESSAGE_CHARS } from "../_shared/policy.ts";
import { searchKnowledge } from "../_shared/kb.ts";
import {
  buildCoinAliasIndex, computeChange, messageAsksCoinPrice,
} from "../_shared/prices.ts";
import type { CoinEntry } from "../_shared/prices.ts";
import { utcDay } from "../_shared/types.ts";

const PROVIDER_TIMEOUT_MS = 30000;
const MAX_ATTEMPTS = 3;
const SPOKEN_FINANCIAL_DISCLAIMER =
  "This is not financial advice — I only told you the price as per the Pakistani market. If you gain or lose anything from it, we are not responsible.";

interface ProviderAttempt {
  providerId: string;
  model: string;
  call: (prompt: string) => Promise<{ ok: true; text: string } | { ok: false; message: string; status?: number }>;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_resolve, reject) => setTimeout(() => reject(new Error("provider_timeout")), ms)),
  ]);
}

async function callJson(url: string, init: Record<string, unknown>, fetchFn: typeof fetch): Promise<{ status: number; json: unknown }> {
  const res = await withTimeout(fetchFn(url, init as RequestInit), PROVIDER_TIMEOUT_MS);
  const status = res.status;
  let j: unknown = null;
  try {
    j = await res.json();
  } catch {
    j = null;
  }
  return { status, json: j };
}

/** Provider callers, tried in order. Each reads its key ONLY from
 * Edge Function secrets (env). A provider with no key configured is
 * skipped silently — the function never invents a key. */
export function providerAttempts(env: (name: string) => string | undefined, fetchFn: typeof fetch): ProviderAttempt[] {
  const attempts: ProviderAttempt[] = [];
  const geminiKey = env("GEMINI_API_KEY");
  if (geminiKey) {
    // Model default is the Node-documented model (audit §5.17);
    // its existence is UNPROVEN — calls timed out in the §AD test.
    const model = env("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
    attempts.push({
      providerId: "gemini",
      model,
      call: async (prompt) => {
        try {
          const { status, json } = await callJson(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
              body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
            },
            fetchFn,
          );
          if (status < 200 || status >= 300) return { ok: false, message: `Gemini answered HTTP ${status}.`, status };
          const candidates = (json as Record<string, unknown>)?.candidates as Array<Record<string, unknown>> | undefined;
          const parts = candidates?.[0]?.content !== undefined
            ? ((candidates[0].content as Record<string, unknown>).parts as Array<Record<string, unknown>> | undefined)
            : undefined;
          const text = parts?.[0]?.text as string | undefined;
          if (typeof text !== "string" || !text.trim()) return { ok: false, message: "Gemini answered without text." };
          return { ok: true, text: text.trim() };
        } catch (e) {
          return { ok: false, message: `Gemini could not be reached: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
        }
      },
    });
  }
  const openAiKey = env("OPENAI_API_KEY");
  const openAiModel = env("OPENAI_MODEL");
  if (openAiKey && openAiModel) {
    const base = env("OPENAI_BASE_URL") ?? "https://api.openai.com/v1";
    attempts.push({
      providerId: "openai",
      model: openAiModel,
      call: async (prompt) => {
        try {
          const { status, json } = await callJson(`${base}/chat/completions`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${openAiKey}` },
            body: JSON.stringify({ model: openAiModel, messages: [{ role: "user", content: prompt }] }),
          }, fetchFn);
          if (status < 200 || status >= 300) return { ok: false, message: `OpenAI-compatible provider answered HTTP ${status}.`, status };
          const choices = (json as Record<string, unknown>)?.choices as Array<Record<string, unknown>> | undefined;
          const text = (choices?.[0]?.message as Record<string, unknown> | undefined)?.content as string | undefined;
          if (typeof text !== "string" || !text.trim()) return { ok: false, message: "The provider answered without text." };
          return { ok: true, text: text.trim() };
        } catch (e) {
          return { ok: false, message: `The provider could not be reached: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
        }
      },
    });
  }
  const groqKey = env("GROQ_API_KEY");
  const groqModel = env("GROQ_MODEL");
  if (groqKey && groqModel) {
    attempts.push({
      providerId: "groq",
      model: groqModel,
      call: async (prompt) => {
        try {
          const { status, json } = await callJson("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey}` },
            body: JSON.stringify({ model: groqModel, messages: [{ role: "user", content: prompt }] }),
          }, fetchFn);
          if (status < 200 || status >= 300) return { ok: false, message: `Groq answered HTTP ${status}.`, status };
          const choices = (json as Record<string, unknown>)?.choices as Array<Record<string, unknown>> | undefined;
          const text = (choices?.[0]?.message as Record<string, unknown> | undefined)?.content as string | undefined;
          if (typeof text !== "string" || !text.trim()) return { ok: false, message: "Groq answered without text." };
          return { ok: true, text: text.trim() };
        } catch (e) {
          return { ok: false, message: `Groq could not be reached: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
        }
      },
    });
  }
  // Keyless lane, last resort (Node: pollinations). Honest status:
  // keyless live chat has effectively never succeeded — a failure
  // here is reported as provider_error, never faked.
  attempts.push({
    providerId: "pollinations",
    model: "pollinations-text",
    call: async (prompt) => {
      try {
        const res = await withTimeout(fetchFn(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`), PROVIDER_TIMEOUT_MS);
        if (res.status < 200 || res.status >= 300) return { ok: false, message: `Pollinations answered HTTP ${res.status}.`, status: res.status };
        const text = await res.text();
        if (!text.trim()) return { ok: false, message: "Pollinations answered without text." };
        return { ok: true, text: text.trim() };
      } catch (e) {
        return { ok: false, message: `Pollinations could not be reached: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
      }
    },
  });
  return attempts;
}

const PRICE_WORD = /\b(price|rate|qeemat|keemat|daam|kitne|kitna|kitni|kya chal|chal rahi|chal raha|batao)\b|\brs\b|\bpkr\b|\$/i;

export async function handleChat(req: Request, clients: Clients): Promise<Response> {
  try {
    if (req.method !== "POST") return methodNotAllowed("POST");
    const user = await requireAuth(req, clients.auth, clients.db);
    const body = await readJson(req);
    const message = typeof body.message === "string" ? body.message : "";
    const lang = typeof body.lang === "string" ? body.lang : "en";
    const day = utcDay();
    const fetchFn = (globalThis.fetch as unknown as typeof fetch).bind(globalThis);

    if (!message.trim()) throw err(400, "validation_failed", "A message is required.");
    if (message.length > MAX_MESSAGE_CHARS) {
      throw err(400, "validation_failed", `One message can be at most ${MAX_MESSAGE_CHARS} characters.`);
    }

    // The local-model layer cannot run on Supabase. Honest 501, never
    // a faked answer.
    if (body.layer === "local-model") {
      return json(501, {
        ok: false,
        code: "local_model_unavailable",
        answerLayer: "local_model_unavailable",
        message: "The on-device local model is not available on the Lovable + Supabase path — there is no GPU, no long-lived process, and no model download on Supabase. It stays available only on the self-hosted Node backend / your PC. Your question can still be answered from the knowledge base or, within your daily API limit, by a cloud provider.",
      });
    }

    const idempotencyKey =
      (typeof req.headers.get("Idempotency-Key") === "string" && req.headers.get("Idempotency-Key")!.trim()) ||
      (typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()) ||
      crypto.randomUUID();

    // Idempotent replay: the stored response, never double-counted.
    const replay = await clients.db.getLogicalByIdempotency(user.userId, idempotencyKey);
    if (replay) {
      return json(200, { ok: replay.status === "ok", answer: replay.responseText, answerLayer: replay.answerLayer, replayed: true });
    }

    // Policy gate FIRST (before any reservation or provider call).
    const blocked = classifyPolicy(message);
    if (blocked) {
      return json(200, { ok: true, answer: blocked.refusal, answerLayer: "policy_blocked", policyRule: blocked.rule });
    }

    const facts = await clients.db.listKnowledgeFacts();

    // KB layer (lexical, threshold 0.5). No API call spent.
    const kb = searchKnowledge(facts, { text: message, lang });
    if (kb) {
      const recorded = await clients.db.recordCountedChat({
        userId: user.userId, userEmail: user.email, idempotencyKey, lang,
        providerId: null, modelUsed: null, status: "ok",
        responseText: kb.fact.answer, answerLayer: "kb", attempts: 0, spendCredit: false,
      });
      let referral: { activated: boolean; bonus: number } | null = null;
      if (recorded.isFirst) {
        try {
          referral = await clients.db.activateReferral(user.userId);
        } catch {
          referral = null; // activation never throws the chat (Node: next message retries)
        }
      }
      return json(200, { ok: true, answer: kb.fact.answer, answerLayer: "kb", factId: kb.fact.id, score: kb.score, referralActivated: referral?.activated ?? false, referralBonus: referral?.bonus ?? 0 });
    }

    // Local-action layer: price answers from the cache only (never a
    // live fetch, never a CMC spend from chat).
    const localAnswer = await tryLocalPriceAnswer(clients, message);
    if (localAnswer) {
      const recorded = await clients.db.recordCountedChat({
        userId: user.userId, userEmail: user.email, idempotencyKey, lang,
        providerId: null, modelUsed: null, status: "ok",
        responseText: localAnswer, answerLayer: "local-action", attempts: 0, spendCredit: false,
      });
      let referral: { activated: boolean; bonus: number } | null = null;
      if (recorded.isFirst) {
        try {
          referral = await clients.db.activateReferral(user.userId);
        } catch {
          referral = null;
        }
      }
      return json(200, { ok: true, answer: localAnswer, answerLayer: "local-action", referralActivated: referral?.activated ?? false, referralBonus: referral?.bonus ?? 0 });
    }

    // Plan / Free gate (count-based). Unassigned users keep 50/day.
    // Admins are never limited.
    const { plan } = await clients.db.getUserPlan(user.userId);
    const allowance = plan?.dailyLimit ?? 50;
    const usedToday = await clients.db.countLogicalToday(user.userId, day);
    let spendCredit = false;
    if (!user.isAdmin) {
      if (plan?.id === "free") {
        const freeGate = await clients.db.reserveFreeFeatureUse(user.userId, "chat", day);
        if (!freeGate.allowed) {
          const balance = await clients.db.referralBalance(user.userId);
          if (balance < 1) {
            return json(429, { error: { code: "quota_exceeded", message: `Aap ki aaj ki Free chat limit (${freeGate.effectiveLimit}/day) khatam ho chuki hai. Your Free daily chat limit of ${freeGate.effectiveLimit} is reached — please try again tomorrow.` } });
          }
          spendCredit = true;
        }
      } else if (usedToday >= allowance) {
        const balance = await clients.db.referralBalance(user.userId);
        if (balance < 1) {
          return json(429, { error: { code: "quota_exceeded", message: `Aap ki aaj ki chat limit (${allowance}/day) khatam ho chuki hai. Your daily chat limit of ${allowance} is reached — please try again tomorrow.` } });
        }
        spendCredit = true;
      }
    }

    // API fallback: atomic reservation per attempt, max 3 attempts,
    // only while budget remains. When the budget is exhausted the API
    // layer is SKIPPED ENTIRELY — zero provider calls are made.
    const providers = providerAttempts(clients.env, fetchFn);
    let attemptsMade = 0;
    let lastError = "No AI provider is configured yet — ask the admin to add a provider key.";
    let providerId: string | null = null;
    let modelUsed: string | null = null;
    let answer: string | null = null;

    for (let i = 0; i < Math.min(MAX_ATTEMPTS, providers.length); i++) {
      if (!user.isAdmin) {
        const reservation = await clients.db.reserveApiCall(user.userId, day);
        if (!reservation.allowed) {
          if (attemptsMade === 0) {
            // Cap-hit BEFORE any attempt: the polite message IS the
            // reply, recorded as a counted logical message (like a
            // provider failure).
            const polite = apiCallLimitMessage(reservation.effectiveLimit);
            await clients.db.recordCountedChat({
              userId: user.userId, userEmail: user.email, idempotencyKey, lang,
              providerId: null, modelUsed: null, status: "provider_error",
              responseText: polite, answerLayer: "api", attempts: attemptsMade, spendCredit,
            });
            return json(429, { error: { code: "api_call_limit_exceeded", message: polite, effectiveLimit: reservation.effectiveLimit, used: reservation.used, day } });
          }
          // Budget ran out DURING retries (an earlier attempt already
          // spent the last call): the send ends as a provider error,
          // not a second cap-hit message.
          break;
        }
      }
      attemptsMade++;
      const attempt = providers[i];
      const res = await attempt.call(message);
      if (res.ok) {
        answer = res.text;
        providerId = attempt.providerId;
        modelUsed = attempt.model;
        break;
      }
      lastError = res.message;
    }

    if (answer === null) {
      await clients.db.recordCountedChat({
        userId: user.userId, userEmail: user.email, idempotencyKey, lang,
        providerId: null, modelUsed: null, status: "provider_error",
        responseText: lastError, answerLayer: "api", attempts: attemptsMade, spendCredit,
      });
      return json(502, { error: { code: "provider_error", message: lastError, attempts: attemptsMade } });
    }

    const recorded = await clients.db.recordCountedChat({
      userId: user.userId, userEmail: user.email, idempotencyKey, lang,
      providerId, modelUsed, status: "ok",
      responseText: answer, answerLayer: "api", attempts: attemptsMade, spendCredit,
    });
    let referral: { activated: boolean; bonus: number } | null = null;
    if (recorded.isFirst) {
      try {
        referral = await clients.db.activateReferral(user.userId);
      } catch {
        referral = null;
      }
    }
    return json(200, {
      ok: true, answer, answerLayer: "api", provider: providerId, model: modelUsed,
      attempts: attemptsMade, referralActivated: referral?.activated ?? false, referralBonus: referral?.bonus ?? 0,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Price answers from the cache only (local-action layer). Returns
 * null when the message is not a price question or the cache has no
 * usable value — the caller then falls through to the API layer. */
async function tryLocalPriceAnswer(clients: Clients, message: string): Promise<string | null> {
  const norm = message.toLowerCase();
  if (!PRICE_WORD.test(norm)) return null;
  const stamp = (fetchedAt: number, stale: boolean) =>
    ` (last checked: ${new Date(fetchedAt).toISOString().slice(0, 16).replace("T", " ")} UTC${stale ? ", may be stale" : ""})`;

  // Crypto: dynamic aliases from the cached top-100 (never hardcoded).
  const cryptoRow = await clients.db.getDailyValue("crypto");
  if (cryptoRow && Array.isArray(cryptoRow.value)) {
    const coins = cryptoRow.value as CoinEntry[];
    const index = buildCoinAliasIndex(coins.map((c) => ({ symbol: c.symbol, name: c.name })));
    const symbol = messageAsksCoinPrice(message, index);
    if (symbol) {
      const coin = coins.find((c) => c.symbol === symbol);
      if (coin) {
        const prev = await clients.db.getPreviousPrice(`crypto:${symbol}`);
        let changeText = "First recorded price — no previous price yet.";
        if (prev && prev.value && typeof (prev.value as Record<string, unknown>).usd === "number") {
          const ch = computeChange(coin.usd, (prev.value as Record<string, unknown>).usd as number);
          if (ch) changeText = `Previously $${(prev.value as Record<string, unknown>).usd}, now $${coin.usd} — ${ch.change >= 0 ? "up" : "down"} $${Math.abs(ch.change)} (${ch.changePct !== null ? `${ch.changePct}%` : "—"}).`;
        }
        const pkr = coin.pkr !== null ? ` (Rs ${coin.pkr.toLocaleString("en-PK")})` : "";
        return `${coin.name} (${coin.symbol}) is $${coin.usd}${pkr} right now. ${changeText}${stamp(cryptoRow.fetchedAt, cryptoRow.stale)} ${SPOKEN_FINANCIAL_DISCLAIMER}`;
      }
      return `I don't have a price for ${symbol} in the cached list yet — the crypto cache may not have refreshed. ${SPOKEN_FINANCIAL_DISCLAIMER}`;
    }
  }

  const readCache = async (key: string) => await clients.db.getDailyValue(key);

  if (/\bpetrol\b|\bdiesel\b/.test(norm)) {
    const fuelRow = await readCache("fuel");
    if (fuelRow && fuelRow.value && typeof fuelRow.value === "object") {
      const prices = ((fuelRow.value as Record<string, unknown>).prices as Array<Record<string, unknown>>) ?? [];
      const wantPetrol = /\bpetrol\b/.test(norm);
      const row = prices.find((p) => p.fuel === (wantPetrol ? "petrol" : "diesel"));
      if (row) {
        const prev = await clients.db.getPreviousPrice(row.fuel as string);
        let changeText = "First recorded price — no previous price yet.";
        if (prev && prev.value && typeof (prev.value as Record<string, unknown>).price === "number") {
          const ch = computeChange(Number(row.price), (prev.value as Record<string, unknown>).price as number);
          if (ch) changeText = `Previously Rs ${((prev.value as Record<string, unknown>).price as number)}/L, now Rs ${row.price}/L — ${ch.change >= 0 ? "up" : "down"} Rs ${Math.abs(ch.change)}/L (${ch.changePct !== null ? `${ch.changePct}%` : "—"}).`;
        }
        return `${row.label} is Rs ${row.price}/L in Pakistan. ${changeText}${stamp(fuelRow.fetchedAt, fuelRow.stale)} ${SPOKEN_FINANCIAL_DISCLAIMER}`;
      }
    }
    return null;
  }
  if (/\bgold\b/.test(norm)) {
    const goldRow = await readCache("gold");
    if (goldRow && goldRow.value && typeof goldRow.value === "object") {
      const v = goldRow.value as Record<string, unknown>;
      if (typeof v.priceUsdPerOunce === "number") {
        const tola = typeof v.pkrPerTola === "number" ? ` (Rs ${Math.round(v.pkrPerTola as number).toLocaleString("en-PK")} per tola)` : "";
        return `Gold is $${v.priceUsdPerOunce} per ounce${tola}.${stamp(goldRow.fetchedAt, goldRow.stale)} ${SPOKEN_FINANCIAL_DISCLAIMER}`;
      }
    }
    return null;
  }
  if (/\bdollar\b/.test(norm)) {
    const dRow = await readCache("dollar");
    if (dRow && dRow.value && typeof dRow.value === "object") {
      const v = dRow.value as Record<string, unknown>;
      if (typeof v.rate === "number") return `One US dollar is Rs ${v.rate} (Pakistani rupees).${stamp(dRow.fetchedAt, dRow.stale)} ${SPOKEN_FINANCIAL_DISCLAIMER}`;
    }
    return null;
  }
  if (/\bsilver\b/.test(norm)) {
    const sRow = await readCache("silver");
    if (sRow && sRow.value && typeof sRow.value === "object") {
      const v = sRow.value as Record<string, unknown>;
      if (typeof v.priceUsdPerOunce === "number") return `Silver is $${v.priceUsdPerOunce} per ounce.${stamp(sRow.fetchedAt, sRow.stale)} ${SPOKEN_FINANCIAL_DISCLAIMER}`;
    }
    return null;
  }
  if (/\boil\b|\bbrent\b/.test(norm)) {
    const oRow = await readCache("oil");
    if (oRow && oRow.value && typeof oRow.value === "object") {
      const v = oRow.value as Record<string, unknown>;
      if (typeof v.priceUsdPerBarrel === "number") return `Brent crude oil is $${v.priceUsdPerBarrel} per barrel.${stamp(oRow.fetchedAt, oRow.stale)} ${SPOKEN_FINANCIAL_DISCLAIMER}`;
    }
    return null;
  }
  return null;
}

