// @ts-nocheck
/**
 * AI provider boundary — shared types (ULTIMATE MASTER §7, Stream S7).
 *
 * This is the ONLY module in the app that knows about AI. Nothing else in
 * `src/` may import an AI SDK, hold an AI endpoint, or call an AI service.
 *
 * AUTH CONTRACT (Decisions Q9 — binding): the documented server side uses
 * **HttpOnly cookie sessions** per `docs/AUTH-DESIGN.md` (which governs).
 * There are NO Bearer tokens in the client and NO API keys anywhere in the
 * frontend: the server reads its key from server-side environment variables
 * only. `AiProviderConfig` below deliberately has NO key / secret / token
 * field — a config that tried to carry one could not even be typed.
 *
 * FREE-FIRST (Decisions Q10 — binding): no paid API, subscription, or
 * billing without Ali's explicit approval. `local` is a first-class provider
 * id. In THIS build there is no backend at all, so every provider id other
 * than `unconfigured` exists as a configuration shape only: its `chat()`
 * never makes a network call and honestly reports that no backend exists.
 *
 * DEPENDENCY NOTES (other streams own these — do NOT invent them here):
 * - `LanguageId`: the canonical type will live in `src/lib/types.ts` once
 *   Stream S6 (language system) lands it. This provisional union covers
 *   the languages in design §6.2 plus the existing `'ur-en'` mixed choice,
 *   which current installs already store. Switch the import when S6 lands.
 * - `ConversationContext`: the real store is Stream S4's
 *   `src/modules/conversation/context.ts` (does not exist yet). The
 *   structural stand-in below is intentionally minimal and shape-compatible
 *   so the integration stream can swap the import without changing the
 *   request shape.
 * - Reply templates: Stream S6 owns `src/modules/command-engine/replies.ts`
 *   (does not exist yet). The unavailable-reply text in `provider.ts` is
 *   English-only until then — see the TODO there.
 */

export type AiProviderId =
  | 'unconfigured'
  | 'sensenova' | 'kilo' | 'aihubmix' | 'routeway' | 'requesty'
  | 'groq' | 'cerebras' | 'zai' | 'gemini' | 'openrouter'
  | 'openai' | 'local' | 'custom';

/** Local-first answer layers (Stream 3) — the layer that actually answered. */
import type { AnswerLayer } from './answer-layers';
export type { AnswerLayer } from './answer-layers';

/** Provisional response-language id — see the module doc comment (S6 owns the canonical one). */
export type LanguageId = 'en' | 'ur' | 'ur-en' | 'pa' | 'hi' | 'ar' | 'it';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
  at: number;
}

export interface ConversationContext {
  /** Turns in order, oldest first. The boundary caps what is sent at 20 (Decisions Q12). */
  turns: ConversationTurn[];
  /** The last locally-parsed intent kind, if any — lets the server disambiguate follow-ups. */
  lastIntent?: string | null;
  /** A confirmation the assistant is waiting on, if any. */
  pendingConfirmation?: { action: string; prompt: string } | null;
}

export interface AiChatMessage {
  role: 'user' | 'assistant' | 'system';
  text: string;
}

/**
 * What the client sends to the AI provider (via the future server — §7.2).
 * By construction this is ONLY: conversation turns + the current utterance
 * (as the last `user` message) + the response language.
 * What NEVER goes: audio, API keys, contacts (except a contact the user
 * explicitly names in the utterance, as text, and only if calling is the
 * intent), calibration samples, error logs. There is no field for any of
 * those, so they cannot be sent by accident.
 */
export interface AiRequest {
  messages: AiChatMessage[];
  lang: LanguageId;
  context: ConversationContext;
}

export type AiFailureKind = 'unconfigured' | 'unauthorized' | 'rate_limited' | 'server_error' | 'offline';

export type AiResponse =
  | { ok: true; text: string; lang: LanguageId; model: string; usage?: { tokens: number }; answerLayer?: AnswerLayer; pendingConfirmation?: 'emergency' | 'offscreen-wake' | null }
  | { ok: false; error: AiFailureKind; message: string };

export interface AiProviderStatus {
  configured: boolean;
  provider: AiProviderId;
  model: string | null;
}

/**
 * Client-side AI provider configuration (design §7.2 / §4.2, Admin settings v2).
 * The settings stream owns the store; this module only accepts the config as
 * a parameter and never imports the Admin store directly.
 * The client stores ONLY these five fields — no secret material, ever.
 */
export interface AiProviderConfig {
  provider: AiProviderId;
  model: string | null;
  /** Server endpoint URL, if a custom/local server is configured. Never a key. */
  endpoint: string | null;
  configured: boolean;
  lastCheckedAt: number | null;
}

export const DEFAULT_AI_PROVIDER_CONFIG: AiProviderConfig = {
  provider: 'unconfigured',
  model: null,
  endpoint: null,
  configured: false,
  lastCheckedAt: null,
};

/**
 * The AI provider client — the only interface the rest of the app uses for AI.
 * `status()` reports the stored configuration in this build (there is no
 * server to ask yet); `chat()` is the single send path. Neither method may
 * make a network call in this build.
 */
export interface AiProviderClient {
  status(): Promise<AiProviderStatus>;
  chat(req: AiRequest): Promise<AiResponse>;
}
