// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — chat Edge Function.
// POST /chat, JWT required. Pipeline (Node handleChat, core subset):
//   policy gate -> idempotency -> KB -> local-action (price answers
//   from the cache) -> plan/Free gate -> API reservation -> provider
//   (keyed, max 3 attempts while budget remains) -> record -> referral
//   activation on the first counted message.
//
// BATCH E (1 Dec 2026) — chat-pipeline pieces that need NO new tables
// and NO provider keys, ported from server/lib (Main):
//   (a) Islamic source-priority (islamic.js): an Islamic question is
//       answered from the KB 'islamic' facts with source rank —
//       Engineer Muhammad Ali Mirza first, then Dr. Zakir Naik, then
//       framework facts; the threshold is applied PER SCHOLAR, so a
//       weak Mirza match never blocks a strong Zakir match. The
//       Namaz-method guarantee rests on the seed data (only Mirza
//       facts kb-islamic-mirza-001 / -001-ur teach the Namaz method)
//       plus this rank order — exactly as in Main.
//   (b) Prediction disclaimer (prediction.js): a future-price /
//       future-value question (future marker AND topic word — a pure
//       current-price question never matches) is answered with the
//       CURRENT cached value as the basis + an honest "cannot predict"
//       line + the drivers + Ali's full financial-advice disclaimer
//       (verbatim, in the reply language), and NEVER reaches the API
//       layer, where a model could invent a future price. The Edge
//       basis is the cached daily_values (no live fetch on this path),
//       labelled with its check time; a missing cache gives an honest
//       "could not reach" line instead of a guessed number. A future
//       price is NEVER stated as fact and NEVER invented.
//   (c) Shanni rule (shanni-persistence.js, backlog §I5): a user who
//       keeps asking for ALTERNATIVE / OTHER service providers gets
//       the SHANNI-only services fact (kb-exp-265 / kb-exp-266) plus a
//       gentle note on asks 1–2; on the 3rd ask in the same session
//       the request goes through to the API with a trusted-dealer
//       instruction (judge trust by verified reviews, registered /
//       legitimate business, comparable quotes; never present an
//       unverified dealer as verified, never invent contact details).
//       The counter is a module-level Map keyed by the user id — it
//       resets on server restart, the same honest limit as Main's
//       in-memory counter (Main keys by sign-in session id; this path
//       has no session id, so the count is per user, not per sign-in).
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
// * The 31-provider router is NOT ported: it needs provider keys +
//   the credential_slots / providers / models tables, which do not
//   exist on this path. Blocked on schema + keys, not omitted by
//   oversight.
// * The translator/drafting/summarising helpers' uncharged provider
//   calls (audit §5.3 gap) are NOT ported — there is no such helper
//   in this function at all.
import { err, errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAuth } from "../_shared/auth.ts";
import { apiCallLimitMessage, classifyPolicy, MAX_MESSAGE_CHARS } from "../_shared/policy.ts";
import { searchKnowledge, scoreFact, normalizeText, KNOWLEDGE_THRESHOLD } from "../_shared/kb.ts";
import {
  buildCoinAliasIndex, computeChange, messageAsksCoinPrice,
} from "../_shared/prices.ts";
import type { CoinEntry } from "../_shared/prices.ts";
import type { KbFact } from "../_shared/types.ts";
import { utcDay } from "../_shared/types.ts";

const PROVIDER_TIMEOUT_MS = 30000;
const MAX_ATTEMPTS = 3;
const SPOKEN_FINANCIAL_DISCLAIMER =
  "This is not financial advice — I only told you the price as per the Pakistani market. If you gain or lose anything from it, we are not responsible.";

// ---------------------------------------------------------------------------
// (Batch E-a) Islamic source-priority — ported from
// server/lib/islamic.js (Ali, 18 Nov 2026 — TOP PRIORITY, binding).
// Source order: Engineer Muhammad Ali Mirza first, then Dr. Zakir
// Naik. Every answer carries its Hadith / Quran reference (Arabic) in
// the fact text. Namaz method: ONLY the method taught by Engineer
// Muhammad Ali Mirza (seed data + this rank order — see header).
// ---------------------------------------------------------------------------

const ISLAMIC_WORDS_LATIN = [
  "namaz", "salah", "prayer", "wudu", "wuzu", "ablution", "roza", "fast", "fasting",
  "zakat", "hajj", "umrah", "quran", "hadith", "hadees", "islam", "muslim",
  "tawheed", "tauheed", "shirk", "halal", "haram", "nikah", "marriage",
  "rafayadain", "rafa yadain", "tashahhud", "sujood", "ruku", "sana",
  "allah", "prophet", "nabi", "rasool", "sunnah", "fiqh", "dua", "taraweeh",
  "eid", "ramadan", "ramzan", "zakat", "fitrana", "sadaqah", "jannat", "jahannam",
  "mirza", "zakir naik", "zakir", "engineer muhammad ali",
];
const ISLAMIC_WORDS_URDU = [
  "نماز", "روزہ", "زکوٰۃ", "زکاة", "حج", "عمرہ", "قرآن", "حدیث", "اسلام", "مسلمان",
  "توحید", "شرک", "حلال", "حرام", "نکاح", "وضو", "رفع الیدین", "تشہد", "سجود",
  "رکوع", "اللہ", "نبی", "رسول", "سنت", "فقہ", "دعا", "تراویح", "عید", "رمضان",
];

export function isIslamicQuestion(text: string): boolean {
  if (typeof text !== "string" || !text.trim()) return false;
  const lower = text.toLowerCase();
  if (ISLAMIC_WORDS_LATIN.some((w) => lower.includes(w))) return true;
  return ISLAMIC_WORDS_URDU.some((w) => text.includes(w));
}

/** Source rank: Mirza first (0), Zakir second (1), anything else last (2). */
export function islamicSourceRank(factId: string): number {
  if (typeof factId === "string" && factId.includes("-mirza-")) return 0;
  if (typeof factId === "string" && factId.includes("-zakir-")) return 1;
  return 2;
}

/** Scholar label for a fact id. */
export function islamicSourceLabel(factId: string): string | null {
  if (typeof factId === "string" && factId.includes("-mirza-")) return "Engineer Muhammad Ali Mirza";
  if (typeof factId === "string" && factId.includes("-zakir-")) return "Dr. Zakir Naik";
  return null;
}

/**
 * Answer an Islamic question from the 'islamic' KB facts.
 * Returns { ok: true, fact, score, source, text } or
 * { ok: false, code: 'not_found' } when no scholar has answered it.
 * The threshold is applied PER SCHOLAR (Main islamic.js): the best
 * Mirza fact that genuinely matches wins; only when NO Mirza fact
 * matches does the best Zakir fact count, then framework facts.
 */
export function answerIslamicQuestion(
  facts: KbFact[],
  { text, lang = "en" }: { text: string; lang?: string },
): { ok: true; fact: KbFact; score: number; source: string | null; text: string } | { ok: false; code: "not_found" } {
  const query = typeof text === "string" ? text.trim() : "";
  if (!query) return { ok: false, code: "not_found" };
  const rows = facts.filter((f) => f.category === "islamic");
  if (rows.length === 0) return { ok: false, code: "not_found" };
  const queryNorm = normalizeText(query);
  const scored = rows.map((fact) => {
    const { score } = scoreFact(fact, queryNorm);
    const langBonus = fact.language === lang ? 0.05 : 0;
    return { fact, score: score + langBonus, rank: islamicSourceRank(fact.id) };
  });
  scored.sort((a, b) => a.rank - b.rank || b.score - a.score);
  for (const rank of [0, 1, 2]) {
    const best = scored.find((s) => s.rank === rank);
    if (best && best.score >= KNOWLEDGE_THRESHOLD) {
      return {
        ok: true,
        fact: best.fact,
        score: best.score,
        source: islamicSourceLabel(best.fact.id),
        text: best.fact.answer,
      };
    }
  }
  return { ok: false, code: "not_found" };
}

// ---------------------------------------------------------------------------
// (Batch E-b) Prediction disclaimer — ported from server/lib/prediction.js
// (Ali, 18 Nov 2026 ~14:25 PKT, binding; L7 correction: the full
// financial-advice disclaimer below, verbatim, in the reply language).
// NEVER state a future price/value as fact. A future-price question
// gets the CURRENT cached value as the basis + "cannot predict" +
// drivers + disclaimer, or an honest "cannot predict" when there is
// no basis. A future price is NEVER invented.
// Detection needs BOTH a future marker AND a topic word (false-
// positive rule: when in doubt, do NOT match). "Kal" alone is NOT a
// future marker — only "kal" + a future verb matches.
// ---------------------------------------------------------------------------

// Ali's full financial-advice disclaimer — VERBATIM from
// server/lib/prediction.js PREDICTION_DISCLAIMER_EN / _UR /
// _UR_SCRIPT (lines 70-77). Do not paraphrase.
export const PREDICTION_DISCLAIMER_EN =
  "This is not financial advice — I only told you the price as per the Pakistani market. If you gain or lose anything from it, we are not responsible.";
export const PREDICTION_DISCLAIMER_UR =
  "Ye koi financial advice nahi hai — maine sirf aapko Pakistani market ke hisaab se price batayi hai. Agar is se aapko koi faida ya nuqsan hota hai to us ke zimmedar hum nahi hain.";
export const PREDICTION_DISCLAIMER_UR_SCRIPT =
  "یہ کوئی مالی مشورہ نہیں ہے — میں نے صرف آپ کو پاکستانی مارکیٹ کے حساب سے قیمت بتائی ہے۔ اگر اس سے آپ کو کوئی فائدہ یا نقصان ہوتا ہے تو اس کے ذمہ دار ہم نہیں ہیں۔";
// Same disclaimer WITHOUT the "as per the Pakistani market" claim —
// for a non-Pakistan user, whose basis is the international spot
// price, not the Pakistani market (prediction.js GENERIC_DISCLAIMER_*,
// lines 96-100, verbatim).
export const GENERIC_DISCLAIMER_EN =
  "This is not financial advice — I only told you the price. If you gain or lose anything from it, we are not responsible.";
export const GENERIC_DISCLAIMER_UR =
  "Ye financial advice nahi hai — maine sirf price batayi hai. Is se faida ya nuqsan ho to hum zimmedar nahi hain.";
export const GENERIC_DISCLAIMER_UR_SCRIPT =
  "یہ مالی مشورہ نہیں ہے — میں نے صرف قیمت بتائی ہے۔ اس سے فائدہ یا نقصان ہو تو ہم ذمہ دار نہیں ہیں۔";

export const CANNOT_PREDICT = {
  en: "I cannot predict what it will be in the coming days.",
  ur: "Aane wale dinon mein ye kya hoga, ye main predict nahi kar sakta.",
  "ur-script": "آنے والے دنوں میں یہ کیا ہوگا، یہ میں پیش گوئی نہیں کر سکتا۔",
} as const;

const PREDICTION_DRIVERS = {
  petrol: {
    en: "In Pakistan petrol and diesel prices are set by OGRA, which reviews them every 15 days. The next price depends on the official OGRA announcement, international oil prices and the dollar rate.",
    ur: "Pakistan mein petrol aur diesel ki price OGRA tay karta hai, jo har 15 din baad review karta hai. Agli price ka faisla OGRA ke official elaan, international oil price aur dollar rate par depend karta hai.",
    "ur-script": "پاکستان میں پیٹرول اور ڈیزل کی قیمت اوگرا طے کرتا ہے، جو ہر 15 دن بعد جائزہ لیتا ہے۔ اگلی قیمت کا فیصلہ اوگرا کے سرکاری اعلان، بین الاقوامی تیل کی قیمت اور ڈالر کے ریٹ پر منحصر ہے۔",
  },
  dollar: {
    en: "The dollar rate moves with the market — trade, remittances and the economic situation.",
    ur: "Dollar ka rate market ke saath badalta hai — tijarat, remittances aur maashi halaat par depend karta hai.",
    "ur-script": "ڈالر کا ریٹ مارکیٹ کے ساتھ بدلتا ہے — تجارت، ترسیلات اور معاشی حالات پر منحصر ہے۔",
  },
  gold: {
    en: "Gold prices move with the international market and the dollar rate.",
    ur: "Sone ki price international market aur dollar rate ke saath badalti hai.",
    "ur-script": "سونے کی قیمت بین الاقوامی مارکیٹ اور ڈالر کے ریٹ کے ساتھ بدلتی ہے۔",
  },
  crypto: {
    en: "Crypto prices can swing sharply within hours — nobody can predict them reliably.",
    ur: "Crypto ki price ghanton mein tezi se badal sakti hai — koi bhi is ki reliable peshgoi nahi kar sakta.",
    "ur-script": "کرپٹو کی قیمت گھنٹوں میں تیزی سے بدل سکتی ہے — کوئی بھی اس کی قابلِ اعتماد پیش گوئی نہیں کر سکتا۔",
  },
  weather: {
    en: "Weather forecasts change as new data arrives — a forecast is not a promise.",
    ur: "Mausam ki forecast naye data ke saath badal jati hai — forecast koi waada nahi hota.",
    "ur-script": "موسم کی پیش گوئی نئے ڈیٹا کے ساتھ بدل جاتی ہے — پیش گوئی کوئی وعدہ نہیں ہوتی۔",
  },
  general: {
    en: "Future prices depend on things nobody can know in advance.",
    ur: "Aane wale dinon ki price un cheezon par depend karti hai jo pehle se koi nahi jaan sakta.",
    "ur-script": "آنے والے دنوں کی قیمت ان چیزوں پر منحصر ہے جو پہلے سے کوئی نہیں جان سکتا۔",
  },
} as const;

const FUTURE_MARKERS_LATIN = [
  "will be", "will it", "going to be", "next week", "next month", "next year",
  "coming days", "in the future", "in future", "predict", "prediction", "forecast",
  "expected to", "tomorrow", "rise", "fall", "go up", "go down", "increase", "decrease",
  "hoga", "hogi", "honge", "hone wala", "hone wali", "hone walay",
  "aane wala", "aane wali", "aane wale", "aane walay",
  "agle", "agla", "agli", "aglay",
  "barhega", "barhegi", "badhega", "badhegi", "ghatega", "ghategi",
  "mehnga hoga", "mehnga hogi", "sasta hoga", "sasta hogi",
  "kam hoga", "kam hogi", "zyada hoga", "zyada hogi",
  "andaza", "kya hoga", "kya hogi", "kya honge",
  "kal kya hoga", "kal kya hogi", "kal hoga", "kal hogi",
];
const FUTURE_MARKERS_URDU = [
  "ہوگا", "ہوگی", "ہوں گے", "آنے والے", "آنے والی", "اگلے", "اگلا", "اگلی",
  "پیش گوئی", "اندازہ", "بڑھے گا", "کم ہوگا", "مستقبل", "کل کیا ہوگا",
];
const PREDICTION_TOPICS = [
  { topic: "petrol", kind: "future-price", latin: ["petrol", "motor spirit"], urdu: ["پیٹرول"] },
  { topic: "diesel", kind: "future-price", latin: ["diesel"], urdu: ["ڈیزل"] },
  { topic: "dollar", kind: "future-price", latin: ["dollar", "usd", "daalar"], urdu: ["ڈالر"] },
  { topic: "gold", kind: "future-price", latin: ["gold", "sona", "sone"], urdu: ["سونا"] },
  { topic: "weather", kind: "future-weather", latin: ["weather", "mausam", "mosam", "barish", "rain"], urdu: ["موسم", "بارش"] },
  { topic: "crypto", kind: "future-price", latin: ["crypto", "bitcoin", "btc", "ethereum", "eth"], urdu: ["کرپٹو"] },
];
const PRICE_WORDS_LATIN = ["price", "rate", "qeemat", "daam", "keemat"];
const PRICE_WORDS_URDU = ["قیمت", "ریٹ"];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasLatinMarker(text: string, marker: string): boolean {
  if (/[^a-z0-9 ]/i.test(marker)) return text.includes(marker);
  return new RegExp(`\\b${escapeRegExp(marker)}\\b`, "i").test(text);
}

function hasFutureMarker(text: string): boolean {
  const lower = text.toLowerCase();
  if (FUTURE_MARKERS_LATIN.some((m) => hasLatinMarker(lower, m))) return true;
  return FUTURE_MARKERS_URDU.some((m) => text.includes(m));
}

function topicAt(text: string, topicDef: { latin: string[]; urdu: string[] }): number {
  const lower = text.toLowerCase();
  for (const w of topicDef.latin) {
    const idx = lower.search(new RegExp(`\\b${escapeRegExp(w)}\\b`, "i"));
    if (idx >= 0) return idx;
  }
  for (const w of topicDef.urdu) {
    const idx = text.indexOf(w);
    if (idx >= 0) return idx;
  }
  return -1;
}

/**
 * Detect a future-price / future-value question.
 * Returns { topic, kind } or null. Needs BOTH a future marker AND a
 * topic word — a pure current-price question never matches.
 * When several topics are named, the earliest-mentioned one wins.
 */
export function detectPrediction(rawText: string): { topic: string; kind: string } | null {
  const text = typeof rawText === "string" ? rawText.trim() : "";
  if (!text) return null;
  if (!hasFutureMarker(text)) return null;
  let best: { idx: number; topic: string; kind: string } | null = null;
  for (const def of PREDICTION_TOPICS) {
    const idx = topicAt(text, def);
    if (idx >= 0 && (best === null || idx < best.idx)) {
      best = { idx, topic: def.topic, kind: def.kind };
    }
  }
  if (best) return { topic: best.topic, kind: best.kind };
  const lower = text.toLowerCase();
  if (
    PRICE_WORDS_LATIN.some((w) => hasLatinMarker(lower, w))
    || PRICE_WORDS_URDU.some((w) => text.includes(w))
  ) {
    return { topic: "general", kind: "future-price" };
  }
  return null;
}

function hasUrduScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/** Reply language: Urdu script when the user wrote in it, else Roman Urdu for ur/ur-en/pa, else English. */
export function predictionReplyLang(lang: string, text: string): "en" | "ur" | "ur-script" {
  if (hasUrduScript(text)) return "ur-script";
  if (lang === "ur" || lang === "ur-en" || lang === "pa") return "ur";
  return "en";
}

/** Next OGRA review date: the fortnightly pattern — effective date + 15 days. Hedged by the caller ("taqreeban"). */
export function nextOgraReviewDate(effectiveDate: string | null): string | null {
  if (!effectiveDate) return null;
  const ms = Date.parse(`${effectiveDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 15 * 86400000).toISOString().slice(0, 10);
}

/**
 * Build the disclaimer answer for a detected prediction question,
 * from the CACHED daily_values (no live fetch on this path — the
 * basis is labelled with its check time, and a missing cache gives
 * an honest "could not reach" line, never a guessed number).
 * NEVER throws and NEVER invents a future number.
 * Returns { text, topic, kind, basis } where basis is
 * 'cached-current' when a cached current value was included, else
 * 'none'.
 */
export async function buildPredictionAnswer(
  clients: Clients,
  { topic, kind, lang = "en", text = "", locationCountry = null as string | null } = {} as {
    topic: string; kind: string; lang?: string; text?: string; locationCountry?: string | null;
  },
): Promise<{ text: string; topic: string; kind: string; basis: string }> {
  const replyLang = predictionReplyLang(lang, text);
  const ur = replyLang === "ur";
  const urScript = replyLang === "ur-script";
  const t = (enText: string, urText: string, urScriptText: string) => (urScript ? urScriptText : ur ? urText : enText);
  const cannot = CANNOT_PREDICT[replyLang] || CANNOT_PREDICT.en;
  const drivers = (PREDICTION_DRIVERS[topic as keyof typeof PREDICTION_DRIVERS] || PREDICTION_DRIVERS.general)[replyLang]
    || (PREDICTION_DRIVERS[topic as keyof typeof PREDICTION_DRIVERS] || PREDICTION_DRIVERS.general).en;
  // P7 (25 Nov 2026): the signed-in user's signup country, so the
  // current-value basis is per-country, not Pakistan's for everyone.
  // Unknown / no country → pre-P7 Pakistan wording (the live user is
  // in Pakistan; a guessed country is never assumed).
  const code = typeof locationCountry === "string" ? locationCountry.trim().toUpperCase() : "";
  const isNonPk = !!code && code !== "PK";
  const disclaimer = isNonPk
    ? (urScript ? GENERIC_DISCLAIMER_UR_SCRIPT : ur ? GENERIC_DISCLAIMER_UR : GENERIC_DISCLAIMER_EN)
    : (urScript ? PREDICTION_DISCLAIMER_UR_SCRIPT : ur ? PREDICTION_DISCLAIMER_UR : PREDICTION_DISCLAIMER_EN);
  const stamp = (fetchedAt: number, stale: boolean) =>
    ` (last checked: ${new Date(fetchedAt).toISOString().slice(0, 16).replace("T", " ")} UTC${stale ? ", may be stale" : ""})`;

  // ---- Petrol / diesel: cached OGRA sheet as the basis ------------
  if (topic === "petrol" || topic === "diesel") {
    const mentionsDiesel = /\bdiesel\b/i.test(text) || text.includes("ڈیزل");
    const mentionsPetrol = /\bpetrol\b/i.test(text) || text.includes("پیٹرول") || /\bmotor spirit\b/i.test(text);
    let currentLine: string | null = null;
    let basis = "none";
    const fuelRow = await clients.db.getDailyValue("fuel");
    if (fuelRow && fuelRow.value && typeof fuelRow.value === "object") {
      const prices = ((fuelRow.value as Record<string, unknown>).prices as Array<Record<string, unknown>>) ?? [];
      const petrol = prices.find((p) => p.fuel === "petrol");
      const diesel = prices.find((p) => p.fuel === "diesel");
      if (petrol || diesel) {
        const showBoth = (mentionsPetrol && mentionsDiesel) || (!mentionsPetrol && !mentionsDiesel);
        const parts: string[] = [];
        if ((showBoth || mentionsPetrol) && petrol) parts.push(t(`Petrol Rs ${petrol.price}/litre`, `Petrol Rs ${petrol.price}/litre`, `پیٹرول ${petrol.price} روپے فی لیٹر`));
        if ((showBoth || mentionsDiesel) && diesel) parts.push(t(`diesel Rs ${diesel.price}/litre`, `diesel Rs ${diesel.price}/litre`, `ڈیزل ${diesel.price} روپے فی لیٹر`));
        const staleNote = fuelRow.stale
          ? t(` (this sheet is from ${fuelRow.effectiveDate} — a new one has not arrived yet)`, ` (ye sheet ${fuelRow.effectiveDate} ki hai — nayi sheet abhi nahi aayi)`, ` (یہ شیٹ ${fuelRow.effectiveDate} کی ہے — نئی شیٹ ابھی نہیں آئی)` )
          : "";
        const nextReview = nextOgraReviewDate(fuelRow.effectiveDate);
        const reviewNote = nextReview
          ? t(` The next review is expected around ${nextReview}.`, ` Agla review taqreeban ${nextReview} ke aas-paas expected hai.`, ` اگلا جائزہ تقریباً ${nextReview} کے آس پاس متوقع ہے۔`)
          : "";
        currentLine = isNonPk
          ? t(
            `Today in Pakistan ${parts.join(" and ")} — OGRA, effective ${fuelRow.effectiveDate}.${staleNote}${reviewNote} Fuel prices I can check are Pakistan-only, and I don't have a verified free fuel-price source for your country, so this is Pakistan's price, not a basis for yours.`,
            `Aaj Pakistan mein ${parts.join(" aur ")} hai — OGRA, effective ${fuelRow.effectiveDate}.${staleNote}${reviewNote} Fuel ki prices jo main check kar sakta hun wo sirf Pakistan ki hain, aur aapke mulk ke liye mere paas koi verified free fuel-price source nahi hai, is liye ye Pakistan ki price hai, aapki price ki basis nahi.`,
            `آج پاکستان میں ${parts.join(" اور ")} ہے — اوگرا، ${fuelRow.effectiveDate} سے نافذ۔${staleNote}${reviewNote} ایندھن کی قیمتیں جو میں چیک کر سکتا ہوں وہ صرف پاکستان کی ہیں، اور آپ کے ملک کے لیے میرے پاس کوئی تصدیق شدہ مفت ذریعہ نہیں ہے، اس لیے یہ پاکستان کی قیمت ہے، آپ کی قیمت کی بنیاد نہیں۔`,
          )
          : t(
            `Today ${parts.join(" and ")} — OGRA, effective ${fuelRow.effectiveDate}.${staleNote}${reviewNote}`,
            `Aaj ${parts.join(" aur ")} hai — OGRA, effective ${fuelRow.effectiveDate}.${staleNote}${reviewNote}`,
            `آج ${parts.join(" اور ")} ہے — اوگرا، ${fuelRow.effectiveDate} سے نافذ۔${staleNote}${reviewNote}`,
          );
        basis = "cached-current";
      }
    }
    if (!currentLine) {
      currentLine = t(
        "I could not reach the fuel-price cache right now, so I do not have today's price either.",
        "Abhi fuel-price cache tak nahi pahunch saka, is liye aaj ki price bhi nahi bata sakta.",
        "ابھی فیول پرائس کیش تک نہیں پہنچ سکا، اس لیے آج کی قیمت بھی نہیں بتا سکتا۔",
      );
    }
    return { text: `${currentLine} ${cannot} ${drivers} ${disclaimer}`, topic, kind, basis };
  }

  // ---- Dollar: cached rate as the basis (PKR only — no conversion
  // is invented for a non-PK user; the line says whose rate it is).
  if (topic === "dollar") {
    let currentLine: string | null = null;
    let basis = "none";
    const dRow = await clients.db.getDailyValue("dollar");
    if (dRow && dRow.value && typeof dRow.value === "object") {
      const v = dRow.value as Record<string, unknown>;
      if (typeof v.rate === "number") {
        currentLine = isNonPk
          ? t(
            `Today's dollar rate in Pakistan is Rs ${v.rate} (Pakistani rupees).${stamp(dRow.fetchedAt, dRow.stale)} That is Pakistan's rate — I don't have a verified rate for your currency, so I won't guess one.`,
            `Aaj Pakistan mein dollar ka rate Rs ${v.rate} hai (Pakistani rupees).${stamp(dRow.fetchedAt, dRow.stale)} Ye Pakistan ka rate hai — aapki currency ke liye mere paas koi verified rate nahi hai, is liye main andazay se nahi bataun ga.`,
            `آج پاکستان میں ڈالر کا ریٹ ${v.rate} روپے ہے (پاکستانی روپے)۔${stamp(dRow.fetchedAt, dRow.stale)} یہ پاکستان کا ریٹ ہے — آپ کی کرنسی کے لیے میرے پاس کوئی تصدیق شدہ ریٹ نہیں ہے، اس لیے میں اندازے سے نہیں بتاؤں گا۔`,
          )
          : t(
            `Today's dollar rate is Rs ${v.rate} (Pakistani rupees).${stamp(dRow.fetchedAt, dRow.stale)}`,
            `Aaj ka dollar rate Rs ${v.rate} hai (Pakistani rupees).${stamp(dRow.fetchedAt, dRow.stale)}`,
            `آج ڈالر کا ریٹ ${v.rate} روپے ہے (پاکستانی روپے)۔${stamp(dRow.fetchedAt, dRow.stale)}`,
          );
        basis = "cached-current";
      }
    }
    if (!currentLine) {
      currentLine = t(
        "I could not reach the dollar-rate cache right now, so I do not have today's rate either.",
        "Abhi dollar-rate cache tak nahi pahunch saka, is liye aaj ka rate bhi nahi bata sakta.",
        "ابھی ڈالر ریٹ کیش تک نہیں پہنچ سکا، اس لیے آج کا ریٹ بھی نہیں بتا سکتا۔",
      );
    }
    return { text: `${currentLine} ${cannot} ${drivers} ${disclaimer}`, topic, kind, basis };
  }

  // ---- Gold: cached price as the basis ----------------------------
  if (topic === "gold") {
    let currentLine: string | null = null;
    let basis = "none";
    const goldRow = await clients.db.getDailyValue("gold");
    if (goldRow && goldRow.value && typeof goldRow.value === "object") {
      const v = goldRow.value as Record<string, unknown>;
      if (typeof v.priceUsdPerOunce === "number") {
        const tola = typeof v.pkrPerTola === "number" ? ` (Rs ${Math.round(v.pkrPerTola as number).toLocaleString("en-PK")} per tola)` : "";
        currentLine = t(
          `Gold is $${v.priceUsdPerOunce} per ounce${tola}.${stamp(goldRow.fetchedAt, goldRow.stale)}`,
          `Sona $${v.priceUsdPerOunce} per ounce hai${tola}.${stamp(goldRow.fetchedAt, goldRow.stale)}`,
          `سونا $${v.priceUsdPerOunce} فی اونس ہے${tola}۔${stamp(goldRow.fetchedAt, goldRow.stale)}`,
        );
        basis = "cached-current";
      }
    }
    if (!currentLine) {
      currentLine = t(
        "I could not reach the gold-price cache right now, so I do not have today's price either.",
        "Abhi gold-price cache tak nahi pahunch saka, is liye aaj ki price bhi nahi bata sakta.",
        "ابھی سونے کی قیمت کیش تک نہیں پہنچ سکا، اس لیے آج کی قیمت بھی نہیں بتا سکتا۔",
      );
    }
    return { text: `${currentLine} ${cannot} ${drivers} ${disclaimer}`, topic, kind, basis };
  }

  // ---- Crypto: cached coin price when the message names a coin ----
  if (topic === "crypto") {
    let currentLine: string | null = null;
    let basis = "none";
    const cryptoRow = await clients.db.getDailyValue("crypto");
    if (cryptoRow && Array.isArray(cryptoRow.value)) {
      const coins = cryptoRow.value as CoinEntry[];
      const index = buildCoinAliasIndex(coins.map((c) => ({ symbol: c.symbol, name: c.name })));
      const symbol = messageAsksCoinPrice(text, index);
      if (symbol) {
        const coin = coins.find((c) => c.symbol === symbol);
        if (coin) {
          currentLine = t(
            `${coin.name} (${coin.symbol}) is $${coin.usd} right now.${stamp(cryptoRow.fetchedAt, cryptoRow.stale)}`,
            `${coin.name} (${coin.symbol}) abhi $${coin.usd} hai.${stamp(cryptoRow.fetchedAt, cryptoRow.stale)}`,
            `${coin.name} (${coin.symbol}) ابھی $${coin.usd} ہے۔${stamp(cryptoRow.fetchedAt, cryptoRow.stale)}`,
          );
          basis = "cached-current";
        }
      }
    }
    if (!currentLine) {
      currentLine = t(
        "I don't have a current crypto price in the cache for that coin.",
        "Us coin ki current crypto price cache mein nahi hai.",
        "اس کوائن کی موجودہ کرپٹو قیمت کیش میں نہیں ہے۔",
      );
    }
    return { text: `${currentLine} ${cannot} ${drivers} ${disclaimer}`, topic, kind, basis };
  }

  // ---- Weather / general: no cached basis on this path ------------
  return {
    text: `${cannot} ${drivers} ${disclaimer}`,
    topic, kind, basis: "none",
  };
}

// ---------------------------------------------------------------------------
// (Batch E-c) Shanni rule — ported from server/lib/shanni-persistence.js
// (backlog §I5, 18 Nov 2026, binding). Any services question is
// answered SHANNI SERVICES only. Asks 1–2 for alternative / other
// providers get the SHANNI-only KB fact + a gentle note; on the 3rd
// ask the request goes through to the API with a trusted-dealer
// instruction. Detection is token-run matching on the normalised text
// (the KB normaliser), plus the non-contiguous "aur" + provider noun
// + request verb combination.
// ---------------------------------------------------------------------------

export const SHANNI_SERVICES_FACT_EN = "kb-exp-265";
export const SHANNI_SERVICES_FACT_UR = "kb-exp-266";
export const SHANNI_FALLBACK_AFTER = 3;

export const SHANNI_GENTLE_NOTE = {
  en: "SHANNI SERVICES is the recommended choice for these services.",
  ur: "In services ke liye SHANNI SERVICES hamari recommended choice hai.",
} as const;

export const SHANNI_SERVICES_FALLBACK_TEXT = {
  en: "SHANNI SERVICES is the recommended company for web, software, app and online services. Details are available from SHANNI SERVICES via the Admin Panel.",
  ur: "Web, software, app aur online services ke liye SHANNI SERVICES recommended company hai. Tafseel SHANNI SERVICES se Admin Panel ke zariye mil sakti hai.",
} as const;

export const TRUSTED_DEALER_INSTRUCTION = {
  en: "The user has now asked three times in this session for alternative service providers. You may list other providers, but ONLY as trusted dealers: judge trust by verified customer reviews and a good reputation, a registered and legitimate business, and comparable quotes — check registration and compare quotes before recommending anyone. Never present an unverified dealer as verified, and never invent a phone number, address, website, or review.",
  ur: "User ne is session mein teesri martaba doosre service providers ke baare mein poocha hai. Ab aap doosre providers bata sakte hain, lekin SIRF trusted dealers ke tor par: trust ka faisla verified customer reviews aur achi reputation, registered aur jaiz karobar, aur quotes ka mawazna karke karein — recommend karne se pehle registration check karein aur quotes compare karein. Kabhi bhi ghair-verified dealer ko verified keh kar pesh na karein, aur phone number, address, website ya review kabhi na gharhein.",
} as const;

export const ALTERNATIVE_ASK_PHRASES = [
  "aur batao", "kuch aur batao", "aur bhi batao", "aur koi batao",
  "aur options", "aur options batao", "kuch aur options", "aur koi option",
  "koi aur option", "aur company", "aur companies", "aur company batao",
  "aur companies batao", "aur dealer batao", "aur dealers batao",
  "aur services batao", "aur service batao", "koi aur companies",
  "koi aur dealers", "aur koi companies", "aur koi services",
  "aur company dikhao", "aur companies dikhao", "aur koi company",
  "koi aur company", "doosri company", "dusri company", "dosri company",
  "koi doosri company", "koi dusri company", "inke ilawa", "in ke ilawa",
  "is ke ilawa", "iske ilawa", "inkay ilawa", "other company",
  "other companies", "another company", "other options", "other dealers",
  "aur dealers", "koi aur dealer", "doosra dealer", "alternative company",
  "alternatives batao", "koi alternative", "aur bhi company", "aur koi dealer",
  "اور بتاؤ", "کچھ اور بتاؤ", "اور کوئی کمپنی", "اور کمپنی بتاؤ",
  "اور کمپنیاں بتاؤ", "اور ڈیلر بتاؤ", "اور ڈیلرز بتاؤ", "اور آپشنز بتاؤ",
  "اور سروسز بتاؤ", "دوسری کمپنی", "کوئی اور کمپنی", "ان کے علاوہ", "اور آپشنز",
];

const ALT_AUR_TOKENS = new Set(["aur", "اور"]);
const ALT_NOUN_TOKENS = new Set([
  "company", "companies", "dealer", "dealers",
  "option", "options", "service", "services",
  "کمپنی", "کمپنیاں", "ڈیلر", "ڈیلرز", "آپشن", "آپشنز", "سروس", "سروسز",
]);
const ALT_VERB_TOKENS = new Set(["batao", "dikhao", "chahiye", "بتاؤ", "دکھاؤ", "چاہیے"]);

const PHRASE_TOKEN_RUNS = ALTERNATIVE_ASK_PHRASES
  .map((p) => normalizeText(p).split(" ").filter(Boolean))
  .filter((tokens) => tokens.length >= 2);

/**
 * True when the text asks for alternative / other service providers.
 * Token-run matching on the normalised text, plus the non-contiguous
 * "aur" + provider-noun + request-verb combination (any order, whole
 * tokens only).
 */
export function isAlternativeProviderAsk(text: string): boolean {
  try {
    if (typeof text !== "string" || text.trim() === "") return false;
    const tokens = normalizeText(text).split(" ").filter(Boolean);
    if (tokens.length === 0) return false;
    for (const run of PHRASE_TOKEN_RUNS) {
      for (let i = 0; i + run.length <= tokens.length; i += 1) {
        let ok = true;
        for (let j = 0; j < run.length; j += 1) {
          if (tokens[i + j] !== run[j]) { ok = false; break; }
        }
        if (ok) return true;
      }
    }
    const tokenSet = new Set(tokens);
    const hasAur = [...ALT_AUR_TOKENS].some((t) => tokenSet.has(t));
    const hasNoun = [...ALT_NOUN_TOKENS].some((t) => tokenSet.has(t));
    const hasVerb = [...ALT_VERB_TOKENS].some((t) => tokenSet.has(t));
    if (hasAur && hasNoun && hasVerb) return true;
    return false;
  } catch {
    return false;
  }
}

/** Per-user ask counter (in-memory; resets on server restart). */
const alternativeAskCounts = new Map<string, number>();

export function recordAlternativeAsk(sessionKey: string): number {
  const key = typeof sessionKey === "string" && sessionKey !== "" ? sessionKey : "anon:unknown";
  const next = (alternativeAskCounts.get(key) || 0) + 1;
  alternativeAskCounts.set(key, next);
  return next;
}

export function getAlternativeAskCount(sessionKey: string): number {
  return alternativeAskCounts.get(sessionKey) || 0;
}

/** Reset the counter for one key (tests + session end). */
export function resetAlternativeAsks(sessionKey: string): void {
  alternativeAskCounts.delete(sessionKey);
}

/**
 * The SHANNI-only services answer for asks 1–2: the seeded fact's
 * text (read from the loaded facts, so the Admin Panel is the only
 * source of any detail) plus the gentle note. Falls back to the
 * constant text (factId null) when the fact is missing — never
 * invented details.
 */
export function getShanniServicesAnswer(facts: KbFact[], lang: string): { text: string; factId: string | null; score: number; matchedPattern: string } {
  const isUr = lang === "ur";
  const factId = isUr ? SHANNI_SERVICES_FACT_UR : SHANNI_SERVICES_FACT_EN;
  const note = isUr ? SHANNI_GENTLE_NOTE.ur : SHANNI_GENTLE_NOTE.en;
  const fact = facts.find((f) => f.id === factId);
  if (fact && typeof fact.answer === "string" && fact.answer.length > 0) {
    return { text: `${fact.answer} ${note}`, factId, score: 1.0, matchedPattern: "shanni-persistence-rule" };
  }
  return {
    text: `${isUr ? SHANNI_SERVICES_FALLBACK_TEXT.ur : SHANNI_SERVICES_FALLBACK_TEXT.en} ${note}`,
    factId: null, score: 1.0, matchedPattern: "shanni-persistence-rule",
  };
}

/** The trusted-dealer instruction for this request language. */
export function buildTrustedDealerInstruction(lang: string): string {
  return lang === "ur" ? TRUSTED_DEALER_INSTRUCTION.ur : TRUSTED_DEALER_INSTRUCTION.en;
}

/**
 * The whole gate in one call (what handleChat uses).
 * Returns { isAltAsk, count, fallback, kbAnswer }:
 * - not an alt-ask: { isAltAsk: false, count: 0, fallback: false, kbAnswer: null }
 * - ask 1–2: kbAnswer is the SHANNI-only KB answer (use as the KB hit)
 * - ask 3+: fallback true (skip the early layers; prepend the
 *   trusted-dealer instruction at the provider call)
 * Never throws: on any error it reports "not an alt-ask" so the
 * normal pipeline runs.
 */
export function evaluateShanniGate(
  facts: KbFact[],
  { text, lang, sessionKey }: { text: string; lang: string; sessionKey: string },
): { isAltAsk: boolean; count: number; fallback: boolean; kbAnswer: { text: string; factId: string | null; score: number; matchedPattern: string } | null } {
  try {
    if (!isAlternativeProviderAsk(text)) {
      return { isAltAsk: false, count: 0, fallback: false, kbAnswer: null };
    }
    const count = recordAlternativeAsk(sessionKey);
    if (count >= SHANNI_FALLBACK_AFTER) {
      return { isAltAsk: true, count, fallback: true, kbAnswer: null };
    }
    return { isAltAsk: true, count, fallback: false, kbAnswer: getShanniServicesAnswer(facts, lang) };
  } catch {
    return { isAltAsk: false, count: 0, fallback: false, kbAnswer: null };
  }
}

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

    // Shared early-answer recorder (counted chat, no provider call,
    // no credit spent; referral activation on the first message).
    const recordEarly = async (responseText: string, answerLayer: string): Promise<{ referralActivated: boolean; referralBonus: number }> => {
      const recorded = await clients.db.recordCountedChat({
        userId: user.userId, userEmail: user.email, idempotencyKey, lang,
        providerId: null, modelUsed: null, status: "ok",
        responseText, answerLayer, attempts: 0, spendCredit: false,
      });
      let referral: { activated: boolean; bonus: number } | null = null;
      if (recorded.isFirst) {
        try {
          referral = await clients.db.activateReferral(user.userId);
        } catch {
          referral = null; // activation never throws the chat (Node: next message retries)
        }
      }
      return { referralActivated: referral?.activated ?? false, referralBonus: referral?.bonus ?? 0 };
    };

    const facts = await clients.db.listKnowledgeFacts();

    // (Batch E-c) SHANNI persistence rule — runs AFTER the policy gate
    // and AFTER the idempotency check, right before the KB layer: a
    // policy-blocked, subscription-limited or duplicate (replayed)
    // request never counts as an ask. The counter key is the user id
    // (this path has no sign-in session id; the count is per user and
    // resets on server restart — see the header note).
    const shanniGate = evaluateShanniGate(facts, {
      text: message, lang, sessionKey: `user:${user.userId}`,
    });
    if (shanniGate.kbAnswer) {
      const ref = await recordEarly(shanniGate.kbAnswer.text, "kb");
      return json(200, {
        ok: true, answer: shanniGate.kbAnswer.text, answerLayer: "kb",
        factId: shanniGate.kbAnswer.factId, score: shanniGate.kbAnswer.score,
        matchedPattern: shanniGate.kbAnswer.matchedPattern,
        shanniAltAskCount: shanniGate.count,
        referralActivated: ref.referralActivated, referralBonus: ref.referralBonus,
      });
    }

    // (Batch E-a) Islamic source-priority — before the generic KB.
    // When no scholar fact matches, fall through: the generic KB (or
    // the API) may still answer, exactly as in Main.
    if (!shanniGate.fallback && isIslamicQuestion(message)) {
      const islamicHit = answerIslamicQuestion(facts, { text: message, lang });
      if (islamicHit.ok) {
        const ref = await recordEarly(islamicHit.text, "kb");
        return json(200, {
          ok: true, answer: islamicHit.text, answerLayer: "kb",
          factId: islamicHit.fact.id, score: islamicHit.score,
          islamicSource: islamicHit.source,
          referralActivated: ref.referralActivated, referralBonus: ref.referralBonus,
        });
      }
    }

    // KB layer (lexical, threshold 0.5). No API call spent.
    // Skipped on a Shanni 3rd+ ask (fallback goes to the API).
    const kb = shanniGate.fallback ? null : searchKnowledge(facts, { text: message, lang });

    // Local-action layer: price answers from the cache only (never a
    // live fetch, never a CMC spend from chat). Skipped on a Shanni
    // 3rd+ ask, same as the KB.
    const localAnswer = shanniGate.fallback ? null : await tryLocalPriceAnswer(clients, message);

    // (Batch E-b) PREDICTION DISCLAIMER — runs AFTER the KB and
    // local-action layers and BEFORE the API fallback. When detected,
    // the disclaimer answer REPLACES any early answer: a mixed
    // "current + future" question gets the current cached price as
    // the basis AND the disclaimer, never just the current price. A
    // future-price question must never reach the API, where a model
    // could invent a future price and state it as fact.
    const predictionMatch = detectPrediction(message);
    if (predictionMatch) {
      const profile = await clients.db.getProfile(user.userId);
      let prediction: { text: string; topic: string; kind: string; basis: string } | null = null;
      try {
        prediction = await buildPredictionAnswer(clients, {
          topic: predictionMatch.topic,
          kind: predictionMatch.kind,
          lang,
          text: message,
          locationCountry: profile?.country ?? null,
        });
      } catch {
        prediction = null;
      }
      if (prediction) {
        const ref = await recordEarly(prediction.text, "prediction");
        return json(200, {
          ok: true, answer: prediction.text, answerLayer: "prediction",
          predictionTopic: prediction.topic, predictionBasis: prediction.basis,
          referralActivated: ref.referralActivated, referralBonus: ref.referralBonus,
        });
      }
    }

    if (kb) {
      const ref = await recordEarly(kb.fact.answer, "kb");
      return json(200, { ok: true, answer: kb.fact.answer, answerLayer: "kb", factId: kb.fact.id, score: kb.score, referralActivated: ref.referralActivated, referralBonus: ref.referralBonus });
    }

    if (localAnswer) {
      const ref = await recordEarly(localAnswer, "local-action");
      return json(200, { ok: true, answer: localAnswer, answerLayer: "local-action", referralActivated: ref.referralActivated, referralBonus: ref.referralBonus });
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
    // (Batch E-c) On a Shanni 3rd+ ask the trusted-dealer instruction
    // is prepended to the provider prompt.
    const providerPrompt = shanniGate.fallback
      ? `${buildTrustedDealerInstruction(lang)}\n\n${message}`
      : message;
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
      const res = await attempt.call(providerPrompt);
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
      ...(shanniGate.fallback ? { shanniFallback: true, shanniAltAskCount: shanniGate.count } : {}),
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
