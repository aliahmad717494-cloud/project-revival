// @ts-nocheck
/**
 * AI provider boundary — the ONLY module that knows about AI
 * (ULTIMATE MASTER §7, Stream S7).
 *
 * AUTH CONTRACT (Decisions Q9 — binding): the documented server side uses
 * **HttpOnly cookie sessions** per `docs/AUTH-DESIGN.md` (which governs).
 * No Bearer tokens in the client; no keys in frontend code, tests, or docs.
 * The server reads its key from server-side environment variables only.
 *
 * FREE-FIRST (Decisions Q10 — binding): no paid API, subscription, or
 * billing without Ali's explicit approval. `local` is a first-class provider
 * id. The provider descriptions below state the cost implication of each
 * provider before it can be saved (the Admin panel wiring is the
 * integration stream's job — it should render these strings).
 *
 * THIS BUILD: there is no backend, no server, no account, and no network
 * call to any AI endpoint. The `unconfigured` provider is the ONLY live
 * implementation. `openai` / `gemini` / `local` / `custom` exist as
 * configuration shapes only: their `chat()` returns an honest failure and
 * NEVER attempts a fetch. No AI response is ever claimed when unconfigured.
 *
 * ROUTING (binding): the local parser ALWAYS runs first. The 9 local
 * intents + `greeting` + `stop` never need AI and keep working offline.
 * Only an `unknown` / general-question turn may be routed to AI, and only
 * when `configured` is true. See `routeTurn()`.
 *
 * FAILURE LOGGING (binding): every AI failure is logged through the
 * existing error log with the CATEGORY only (`ai/<error>`), never the
 * request body, never the utterance, never any user data.
 */

import type { ParsedCommand } from '../command-engine/parser';
import { logError } from '../privacy/error-log';
import type {
  AiFailureKind,
  AiProviderClient,
  AiProviderConfig,
  AiProviderId,
  AiProviderStatus,
  AiRequest,
  AiResponse,
  ConversationContext,
  LanguageId,
} from './types';

export type {
  AiFailureKind,
  AiProviderClient,
  AiProviderConfig,
  AiProviderId,
  AiProviderStatus,
  AiRequest,
  AiResponse,
  ConversationContext,
  LanguageId,
} from './types';
export { DEFAULT_AI_PROVIDER_CONFIG } from './types';

/** Max conversation turns sent to a provider (Decisions Q12: 20-turn cap). */
export const AI_MAX_TURNS = 20;

/** A parsed turn the router can decide on. `stop` is owned by Stream S8 / the parser — it is listed here so routing already covers it as local. */
export type RoutableCommand = ParsedCommand | { kind: 'stop' };

/** Turns that never need AI: the 9 local intents + greeting + stop. They keep working offline. */
export const LOCAL_TURN_KINDS: ReadonlySet<RoutableCommand['kind']> = new Set([
  'create_task',
  'create_calendar_event',
  'set_alarm',
  'create_reminder',
  'get_weather',
  'get_fuel_price',
  'start_focus',
  'get_daily_summary',
  'get_prayer_times',
  'greeting',
  'stop',
]);

export type RouteDecision = 'local' | 'ai' | 'ai-unavailable';

/**
 * Pure routing rule (binding, §7.2): local first, always.
 * - A known local turn → `'local'` (whether AI is configured or not).
 * - An `unknown` (or otherwise unrecognised) turn → `'ai'` only when a
 *   provider is configured, otherwise `'ai-unavailable'`.
 * The caller (integration stream) speaks `aiUnavailableReply()` for the
 * `'ai-unavailable'` case; it must never claim an AI answer was produced.
 */
export function routeTurn(
  parsed: RoutableCommand,
  aiStatus: Pick<AiProviderStatus, 'configured'>,
): RouteDecision {
  if (LOCAL_TURN_KINDS.has(parsed.kind)) return 'local';
  return aiStatus.configured ? 'ai' : 'ai-unavailable';
}

/** Plain-English names of what the assistant can still do locally — used inside the unavailable reply. */
export const LOCAL_CAPABILITIES_EN: readonly string[] = [
  'create tasks',
  'set reminders and alarms',
  'add calendar events',
  'check the weather, fuel prices, and prayer times',
  'start a focus session',
  'give you a daily summary',
];

/**
 * Honest reply for a turn that needs AI when no provider is connected
 * (design §7.2, binding wording).
 * TODO (Stream S6 — language system): localise this per language via
 * `src/modules/command-engine/replies.ts` when it exists. Until then this
 * is English-only by design — do NOT invent per-language templates here.
 * `localCapabilities` lets the integration stream pass the localised list
 * once S6 lands; it defaults to the English list above.
 */
export function aiUnavailableReply(
  _lang: LanguageId,
  localCapabilities: readonly string[] = LOCAL_CAPABILITIES_EN,
): string {
  return (
    "I don't have an AI provider connected yet, so I can't answer that — " +
    `I can still do ${localCapabilities.join(', ')}.`
  );
}

/**
 * User-facing message for an AI failure kind (binding, §7.2).
 * - `offline` ⇒ connection hint. `rate_limited` ⇒ busy hint; the client
 *   must NOT retry in a loop.
 * - `unauthorized` ⇒ the Admin-only notice goes to admins ONLY. A
 *   non-admin user sees nothing beyond "unavailable" — never the
 *   credential detail.
 * - `server_error` / `unconfigured` ⇒ generic unavailable wording.
 * TODO (Stream S6): localise via the replies module when it exists.
 */
export function aiFailureUserMessage(
  error: AiFailureKind,
  opts: { isAdmin: boolean; lang?: LanguageId } = { isAdmin: false },
): string {
  switch (error) {
    case 'unconfigured':
      return aiUnavailableReply(opts.lang ?? 'en');
    case 'offline':
      return "I couldn't reach the AI service — check your connection";
    case 'rate_limited':
      return 'The AI service is busy — try again in a moment';
    case 'unauthorized':
      return opts.isAdmin
        ? 'AI provider credentials rejected — check the server configuration'
        : 'The AI service is unavailable right now.';
    case 'server_error':
      return 'The AI service is unavailable right now.';
  }
}

/** Log an AI failure with the CATEGORY ONLY — never the request body, utterance, or user data. */
export function logAiFailure(error: AiFailureKind): void {
  logError('ai-provider', `ai/${error}`);
}

/**
 * Cost implication of each provider, for the Admin panel to show BEFORE the
 * choice can be saved. Free-first: nothing paid is activated without Ali's
 * explicit approval. (Admin panel wiring is the integration stream's job —
 * these strings are exported for it to render.)
 */
export const AI_PROVIDER_DESCRIPTIONS: Record<
  AiProviderId,
  { label: string; cost: string; note: string }
> = {
  unconfigured: {
    label: 'Not configured',
    cost: 'Free — nothing leaves this device for AI.',
    note: 'AI provider: not configured — nothing leaves this device for AI.',
  },
  openai: {
    label: 'OpenAI',
    cost: "OpenAI: paid, usage-billed — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  gemini: {
    label: 'Gemini',
    cost: "Gemini: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  sensenova: {
    label: 'SenseNova',
    cost: "SenseNova: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  kilo: {
    label: 'Kilo Gateway',
    cost: "Kilo Gateway: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  aihubmix: {
    label: 'AIHubMix',
    cost: "AIHubMix: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  routeway: {
    label: 'Routeway',
    cost: "Routeway: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  requesty: {
    label: 'Requesty',
    cost: "Requesty: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  groq: {
    label: 'Groq',
    cost: "Groq: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  cerebras: {
    label: 'Cerebras',
    cost: "Cerebras: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  zai: {
    label: 'Z.ai',
    cost: "Z.ai: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  openrouter: {
    label: 'OpenRouter',
    cost: "OpenRouter: billed by usage depending on the plan — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
  local: {
    label: 'Local',
    cost: 'Local: free / on-device — no paid API, no account needed.',
    note: 'On-device or self-hosted model; no provider account and no usage billing.',
  },
  custom: {
    label: 'Custom endpoint',
    cost: "Custom: cost depends on the endpoint you point it at — needs Ali's approval.",
    note: 'Requires a backend server; the key lives in server-side environment variables only.',
  },
};

/**
 * Admin-facing copy for the "API provider configuration" section.
 * The key sentence is kept verbatim from the existing Admin panel copy:
 * "keys will live in server-side environment variables only."
 * (Integration stream: render these in AdminPanel.tsx — do not edit that
 * file from this stream.)
 */
export const AI_ADMIN_COPY = {
  statusNotConfigured: 'AI provider: not configured — nothing leaves this device for AI.',
  statusConfigured: (provider: AiProviderId, model: string | null): string =>
    `AI provider: ${AI_PROVIDER_DESCRIPTIONS[provider].label}` +
    (model ? ` (model ${model})` : '') +
    ' — configured on the server.',
  noKeysInClient:
    'No API keys, no provider accounts, no keys stored anywhere in this project. ' +
    'Do not put secrets in frontend code; when a backend exists, keys will live ' +
    'in server-side environment variables only.',
  authContract:
    'Authentication uses HttpOnly cookie sessions (docs/AUTH-DESIGN.md). ' +
    'No Bearer tokens in the client; the server reads its key from server-side ' +
    'environment variables only.',
  noBackend:
    'No AI backend is configured in this build — the provider setting cannot be honoured yet.',
} as const;

/**
 * Build the request the (future) server sends to the provider, from the
 * current utterance + conversation context. By construction this contains
 * ONLY conversation turns + the utterance + the response language — there
 * is no field for audio, keys, contacts, calibration samples, or error
 * logs, so none of those can be included. Turns are capped at the newest
 * 20 (Decisions Q12).
 */
export function buildAiRequest(
  utterance: string,
  lang: LanguageId,
  context: ConversationContext,
): AiRequest {
  const turns = context.turns.slice(-AI_MAX_TURNS);
  return {
    messages: [
      ...turns.map((t) => ({ role: t.role, text: t.text })),
      { role: 'user' as const, text: utterance },
    ],
    lang,
    context: { ...context, turns },
  };
}

/** The `unconfigured` provider — the ONLY live implementation in this build. */
class UnconfiguredAiProviderClient implements AiProviderClient {
  async status(): Promise<AiProviderStatus> {
    return { configured: false, provider: 'unconfigured', model: null };
  }

  async chat(_req: AiRequest): Promise<AiResponse> {
    // No network call, ever. The failure is logged with the category only.
    logAiFailure('unconfigured');
    return {
      ok: false,
      error: 'unconfigured',
      message: aiUnavailableReply('en'),
    };
  }
}

/**
 * Configuration-shape stub for `openai` / `gemini` / `local` / `custom`.
 * There is no backend in this build, so `chat()` NEVER attempts a fetch
 * and honestly reports that no backend exists. `status()` reports the
 * stored configuration only — it is not a live server check, and this
 * module never updates `lastCheckedAt` (the settings stream owns the store).
 */
class ConfiguredProviderStub implements AiProviderClient {
  constructor(private readonly config: AiProviderConfig) {}

  async status(): Promise<AiProviderStatus> {
    return {
      configured: this.config.configured,
      provider: this.config.provider,
      model: this.config.model,
    };
  }

  async chat(_req: AiRequest): Promise<AiResponse> {
    // No network call, ever — no backend exists in this build.
    if (!this.config.configured) {
      logAiFailure('unconfigured');
      return { ok: false, error: 'unconfigured', message: aiUnavailableReply('en') };
    }
    logAiFailure('server_error');
    return { ok: false, error: 'server_error', message: AI_ADMIN_COPY.noBackend };
  }
}

/**
 * Create the AI provider client for a stored config. The config is passed
 * in as a parameter — this module never imports the Admin store directly
 * (the settings stream owns that store).
 */
export function createAiProviderClient(config: AiProviderConfig): AiProviderClient {
  if (config.provider === 'unconfigured') return new UnconfiguredAiProviderClient();
  return new ConfiguredProviderStub(config);
}
