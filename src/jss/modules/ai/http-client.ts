// @ts-nocheck
/**
 * HTTP AI provider client — the ONE new implementation of the existing
 * AiProviderClient interface (design §3.1), talking to the local chat
 * server over same-origin /api/v1. No interface change, no second AI
 * boundary: routeTurn / buildAiRequest / the 20-turn cap / the local-first
 * rule are unchanged.
 *
 * Selection (in App.tsx, next to createAiProviderClient): the app probes
 * GET /api/v1/health first. If the server answers and reports a configured
 * provider, this client is used; otherwise the existing
 * createAiProviderClient() path runs unchanged — which honestly reports
 * unconfigured.
 *
 * Backend-down behaviour (design §3.2, binding): the chat shows the honest
 * "chat backend unavailable" state. This client NEVER fakes a response,
 * never invents an answer, never falls back to browser-side keys, and never
 * falls back to browser-side counting. There is no offline chat mode.
 *
 * Identity: the server counts per Admin-assigned email. The caller passes
 * it via `userEmail` (Admin Panel → src/modules/ai/chat-identity.ts);
 * when none is assigned the documented single-device placeholder
 * 'local@device.local' is sent. It is a loopback-only placeholder, not an
 * account, and the server re-derives the effective limit server-side —
 * the client can never raise its own limit (a client-supplied plan is
 * ignored by the server).
 */
import {
  createAiProviderClient,
  aiUnavailableReply,
  logAiFailure,
} from './provider';
import { getApiBaseUrl, getBackendUnavailableMessage } from '../config';
import { isAnswerLayer } from './answer-layers';
import { isNative } from '../platform';
import { getSupabaseAuthHeaders } from '../auth/supabase-auth';
import type {
  AiProviderClient,
  AiProviderConfig,
  AiProviderId,
  AiProviderStatus,
  AiRequest,
  AiResponse,
} from './types';

/** Exact backend-down wording (design §3.2). */
export const BACKEND_UNAVAILABLE_MESSAGE =
  'Chat backend unavailable — the backend could not be reached. Please try again later.';

/** v1 single-device placeholder identity (see module doc comment). */
export const LOCAL_DEVICE_EMAIL = 'local@device.local';

export interface HttpAiProviderOptions {
  /** API base URL (same-origin default; the Vite dev proxy forwards /api). */
  baseUrl?: string;
  /** Admin-assigned email for per-user counting; placeholder when absent. */
  userEmail?: string | null;
  /** Named-profile id from ali-ai-voice-agent.profiles.v1, or null. */
  profileId?: string | null;
  /** Store the reply server-side for idempotent re-send (conversation opt-in only). */
  storeReply?: boolean;
  /**
   * Phase 5 Android rebuild — Supabase path JWT attach (§3.4, settled
   * as Supabase Auth JWT). Resolves the Authorization headers for this
   * client's base URL. Defaults to `getSupabaseAuthHeaders`, which
   * returns `{ Authorization: 'Bearer <Supabase JWT>' }` ONLY when the
   * base IS the Supabase Edge Functions URL and a Supabase session
   * exists — `{}` for every Node/self-hosted/same-origin base, so the
   * token never leaks to another backend. A throwing resolver is
   * treated as "no headers" (the call still goes out; the Edge
   * Function answers 401 honestly). Test seam: inject a stub.
   */
  authHeadersFn?: (baseUrl: string) => Promise<Record<string, string>>;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /**
   * MASTER FINAL (Stream 7): abort signal for the in-flight chat send
   * (App's per-send stop controller — the Stop button aborts it).
   * Absent = the send can only time out (30 s), as before.
   */
  abortSignal?: AbortSignal | null;
}

export interface BackendProbe {
  reachable: boolean;
  configured: boolean;
  activeProviders: string[];
  /** Keyless providers active right now (server truth, migration v7). */
  keylessActiveProviders: string[];
}

/** Health-probe timeout (design §3.1: short timeout, e.g. 1500 ms). */
export const HEALTH_PROBE_TIMEOUT_MS = 1500;
/** A failed probe is cached for 30 s so a down server does not spam the console. */
const FAILED_PROBE_CACHE_MS = 30_000;

let lastFailedProbeAt = 0;

function fetchWithTimeout(fetchFn: typeof fetch, url: string, ms: number, init: RequestInit = {}, externalSignal?: AbortSignal | null): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  // MASTER FINAL (Stream 7): an external abort signal (the Stop
  // button's per-send controller) is combined with the timeout — the
  // fetch dies on whichever fires first.
  const signal = externalSignal ? AbortSignal.any([externalSignal, controller.signal]) : controller.signal;
  return fetchFn(url, { ...init, signal }).finally(() => clearTimeout(timer));
}

/** Probe the chat backend once. Never throws — unreachable means reachable:false. */
export async function probeChatBackend(
  baseUrl = getApiBaseUrl(),
  fetchFn: typeof fetch = fetch,
): Promise<BackendProbe> {
  const now = Date.now();
  if (now - lastFailedProbeAt < FAILED_PROBE_CACHE_MS) {
    return { reachable: false, configured: false, activeProviders: [], keylessActiveProviders: [] };
  }
  try {
    const res = await fetchWithTimeout(fetchFn, `${baseUrl}/health`, HEALTH_PROBE_TIMEOUT_MS);
    if (!res.ok) {
      lastFailedProbeAt = now;
      return { reachable: false, configured: false, activeProviders: [], keylessActiveProviders: [] };
    }
    const health = (await res.json()) as { configured?: boolean; activeProviders?: string[]; keylessActiveProviders?: string[] };
    return {
      reachable: true,
      configured: health.configured === true,
      activeProviders: Array.isArray(health.activeProviders) ? health.activeProviders : [],
      keylessActiveProviders: Array.isArray(health.keylessActiveProviders) ? health.keylessActiveProviders : [],
    };
  } catch {
    lastFailedProbeAt = now;
    return { reachable: false, configured: false, activeProviders: [], keylessActiveProviders: [] };
  }
}

/** Test seam: reset the failed-probe cache. */
export function resetProbeCache(): void {
  lastFailedProbeAt = 0;
}

/**
 * Every provider id the chat server can report as active (the 13-provider
 * registry: the ten managed providers plus openai / local / custom).
 * Previously this was the stale 4-provider set (openai/gemini/local/custom)
 * and status() collapsed any other active provider to 'custom' — a wrong
 * identity. The set is exported so tests can assert it stays in sync with
 * the server registry.
 */
export const CONFIGURED_PROVIDER_IDS: ReadonlySet<string> = new Set([
  'sensenova', 'kilo', 'aihubmix', 'routeway', 'requesty',
  'groq', 'cerebras', 'zai', 'gemini', 'openrouter',
  'openai', 'local', 'custom',
]);

export class HttpAiProviderClient implements AiProviderClient {
  private readonly baseUrl: string;
  private readonly userEmail: string;
  private readonly profileId: string | null;
  private readonly storeReply: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly abortSignal: AbortSignal | null;
  private readonly authHeadersFn: (baseUrl: string) => Promise<Record<string, string>>;

  constructor(options: HttpAiProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? getApiBaseUrl();
    this.userEmail = options.userEmail ?? LOCAL_DEVICE_EMAIL;
    this.profileId = options.profileId ?? null;
    this.storeReply = options.storeReply ?? false;
    this.fetchFn = options.fetchFn ?? fetch;
    this.abortSignal = options.abortSignal ?? null;
    this.authHeadersFn = options.authHeadersFn ?? getSupabaseAuthHeaders;
  }

  async status(): Promise<AiProviderStatus> {
    const probe = await probeChatBackend(this.baseUrl, this.fetchFn);
    if (!probe.reachable || !probe.configured) {
      return { configured: false, provider: 'unconfigured', model: null };
    }
    const first = probe.activeProviders[0];
    // A known server provider keeps its own id; only a genuinely unknown
    // id falls back to 'custom' (never a known provider mislabelled).
    const provider: AiProviderId =
      first && CONFIGURED_PROVIDER_IDS.has(first) ? (first as AiProviderId) : 'custom';
    return { configured: true, provider, model: null };
  }

  async chat(req: AiRequest): Promise<AiResponse> {
    const idempotencyKey =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `key-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let res: Response;
    try {
      // Phase 5 — Supabase path: attach the Supabase JWT when (and
      // only when) this base is the Edge Functions URL and a session
      // exists. Node/self-hosted bases get no Authorization header.
      // A failing resolver means "no headers", never a failed send.
      let authHeaders: Record<string, string> = {};
      try {
        authHeaders = await this.authHeadersFn(this.baseUrl);
      } catch {
        authHeaders = {};
      }
      res = await fetchWithTimeout(
        this.fetchFn,
        `${this.baseUrl}/chat`,
        30_000,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            idempotencyKey,
            user: { email: this.userEmail, profileId: this.profileId, plan: 'free' },
            messages: req.messages.slice(-20).map((m) => ({ role: m.role, text: m.text })),
            lang: req.lang,
            model: null,
            storeReply: this.storeReply,
            // MASTER FINAL (Stream 7): the server's two-turn flows
            // (emergency call, off-screen wake-up) need the pending
            // key back on the next turn, plus the native flag so the
            // server answers honestly on web vs APK. Only the pending
            // ACTION string travels — never the full local context.
            context: {
              pendingConfirmation: req.context?.pendingConfirmation?.action ?? null,
              native: isNative(),
            },
          }),
        },
        this.abortSignal,
      );
    } catch {
      logAiFailure('offline');
      return { ok: false, error: 'offline', message: getBackendUnavailableMessage(this.baseUrl) };
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      logAiFailure('server_error');
      return { ok: false, error: 'server_error', message: 'The AI service is unavailable right now.' };
    }
    if (res.ok && body && typeof body === 'object' && (body as { ok?: unknown }).ok === true) {
      const ok = body as { text?: unknown; lang?: AiRequest['lang']; model?: unknown; answerLayer?: unknown; pendingConfirmation?: unknown; usage?: { inputTokens?: number | null; outputTokens?: number | null } };
      if (typeof ok.text === 'string') {
        const tokens = (ok.usage?.inputTokens ?? 0) + (ok.usage?.outputTokens ?? 0);
        return {
          ok: true,
          text: ok.text,
          lang: ok.lang ?? req.lang,
          model: typeof ok.model === 'string' ? ok.model : 'chat-server',
          // Local-first layer (Stream 3): the server labels the layer
          // that actually answered (kb / local-model / api). Absent
          // only on a pre-layer server — the reply came through the
          // server's provider path, so 'api' is the honest fallback
          // there; the current server always sends the label.
          answerLayer: isAnswerLayer(ok.answerLayer) ? ok.answerLayer : 'api',
          // MASTER FINAL (Stream 7): the server's two-turn pending
          // key ('emergency' | 'offscreen-wake') travels back so the
          // turn processor stores it for the next turn. Anything else
          // is not a server key and is dropped.
          pendingConfirmation: ok.pendingConfirmation === 'emergency' || ok.pendingConfirmation === 'offscreen-wake'
            ? ok.pendingConfirmation
            : null,
          ...(tokens > 0 ? { usage: { tokens } } : {}),
        };
      }
      if (ok.text === null && (body as { duplicate?: unknown }).duplicate === true) {
        // Idempotent re-send whose reply was not stored (persistence off):
        // honest message, never a fake reply.
        return {
          ok: false,
          error: 'server_error',
          message: 'That message was already sent; its reply was not stored. Please send a new message.',
        };
      }
    }
    const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
    switch (err?.code) {
      case 'policy_blocked':
        // The server's exact Urdu message is displayed verbatim.
        return { ok: false, error: 'server_error', message: err.message ?? aiUnavailableReply(req.lang) };
      case 'quota_exceeded':
        // The server's exact daily-limit message, shown verbatim (design
        // §4.3) — a limit-reached reply must not read like a busy retry.
        logAiFailure('rate_limited');
        return { ok: false, error: 'rate_limited', message: err.message ?? 'Daily chat limit reached. Try again tomorrow.' };
      case 'rate_limited':
        logAiFailure('rate_limited');
        return { ok: false, error: 'rate_limited', message: err.message ?? 'The AI service is busy — try again in a moment' };
      case 'not_configured':
        // New 503 code (Surprise-2 closure, 2026-11-16): the server
        // answered that no provider is genuinely configured (a keyed +
        // tested slot is required now — an untested slot never routes).
        // The server's message names the fix; show it verbatim.
        logAiFailure('server_error');
        return { ok: false, error: 'server_error', message: err.message ?? aiUnavailableReply(req.lang) };
      case 'service_unavailable':
        // The server IS reachable here — it answered 503 (e.g. the
        // provider was disabled after the health probe, or the probe
        // and the send raced). Saying "start the chat server" would be
        // wrong: the server is up, it has no provider configured. The
        // server's own message is the honest wording ("No AI provider
        // is configured…"); fall back to the backend-down message only
        // when the server sent none. Kind is 'server_error', not
        // 'offline' — the AiChatPanel must not flip to "down" on this.
        logAiFailure('server_error');
        return { ok: false, error: 'server_error', message: err.message ?? getBackendUnavailableMessage(this.baseUrl) };
      default:
        logAiFailure('server_error');
        return { ok: false, error: 'server_error', message: 'The AI service is unavailable right now.' };
    }
  }
}

/**
 * Resolve the AI client for one turn (design §3.1 selection rule).
 * Probes the server; when it answers configured, the HTTP client is used.
 * Otherwise the stored-config path runs unchanged (honest unconfigured).
 * Returns the client plus whether AI can actually answer this turn.
 */
export async function resolveAiClient(
  adminConfig: AiProviderConfig,
  options: HttpAiProviderOptions = {},
): Promise<{ client: AiProviderClient; configured: boolean }> {
  const probe = await probeChatBackend(options.baseUrl ?? getApiBaseUrl(), options.fetchFn ?? fetch);
  if (probe.reachable && probe.configured) {
    return { client: new HttpAiProviderClient(options), configured: true };
  }
  return { client: createAiProviderClient(adminConfig), configured: adminConfig.configured };
}
