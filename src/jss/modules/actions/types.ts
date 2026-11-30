// @ts-nocheck
/**
 * Action registry types (ULTIMATE MASTER §8.1, Stream S4/S8).
 *
 * The registry is DATA, not a switch: each action is its own module
 * under `src/modules/actions/` exporting one `ActionDefinition`, and
 * `registry.ts` registers it once at startup. Adding an action is
 * adding a file + one `registerAction` call.
 *
 * The 9 TXS contracts stay as the PAYLOAD VALIDATION layer
 * (`integration/contracts.ts`, unchanged in shape): a TXS action builds
 * its contract payload and validates it before any transport. Outcomes
 * stay honest: `not_connected` (TXS), `saved_locally` (reminder),
 * `invalid`, plus `needs_confirmation`, `done_locally` (stop,
 * call-initiated, device-clock answers), `done_remote` (Stream 8: a
 * TXS call that actually succeeded — the message is the TXS result,
 * spoken verbatim by the turn processor) and `unavailable`
 * (AI/provider-gated, or TXS answered but the effect did not happen,
 * e.g. a focus-timer conflict).
 *
 * COMPATIBILITY: `executeCommand` stays SYNCHRONOUS (App.tsx and the
 * existing tests call it synchronously). Every built-in action runs
 * synchronously — they are all local. A future async action returns a
 * Promise from `run()` and must be executed via `executeCommandAsync`;
 * the sync path reports that honestly instead of hanging.
 */
import type { ParsedCommand } from '../command-engine/parser';
import type { ConversationContext, PendingConfirmation } from '../conversation/context';
import type { AiProviderClient } from '../ai/types';
import type { ContactStore } from '../contacts/contacts';
import type { LanguageId } from '../language/registry';
import type { ReplyVariant } from '../command-engine/replies';

export type { ReplyVariant };

export interface ActionContext {
  conversation: ConversationContext;
  contacts: ContactStore;
  ai: AiProviderClient | null;
  /** TTS handle for actions that need to silence output (stop).
   *  Null in tests / when TTS is unavailable. The action only ever
   *  calls `cancel()` — it never speaks. */
  tts: { cancel(): void } | null;
  /**
   * Abort handle for the in-flight send (Stream 3, §A5): App wires
   * this to the AbortController of the current AI chat fetch, so the
   * stop action can kill a pending send at once instead of letting
   * it run to completion in the background. Optional — null when no
   * send is in flight or the caller has no abort handle.
   */
  abortPendingSend?: (() => void) | null;
  /** Response language resolved for this turn (S6 detect.ts). */
  language: LanguageId;
  /** 'roman' for Roman-Urdu input, else 'script'. */
  variant: ReplyVariant;
  /** Dialling default prepended ONLY to numbers starting with `0`
   *  (PK `+92`). A setting, shown when confirming — never invented. */
  diallingDefault: string;
  /**
   * The confirmation the user just answered "yes" to, if any. An
   * action that `requiresConfirmation` proceeds ONLY when this matches
   * its own name and the same command; otherwise it returns
   * `needs_confirmation` with the read-back prompt.
   */
  confirmation?: PendingConfirmation | null;
  /** Device clock override (tests). Defaults to `new Date()`. */
  now?: Date;
  /**
   * Info-backend seam (Stream 7 — weather/prayer/fuel): fetch used to
   * call the local chat server's /api/v1/info/* routes. Defaults to
   * the global fetch in the action; tests inject a mock.
   */
  infoFetch?: typeof fetch;
  /**
   * On-device seam (§AL Stream 2): fetch used for the free, no-key
   * public APIs the device calls directly when no backend is
   * reachable (Open-Meteo, ExchangeRate-API, wttr.in). Kept separate
   * from `infoFetch` on purpose — the backend transport must never
   * be reused for public-internet calls. Defaults to the global
   * fetch in the action; tests inject a mock.
   */
  onDeviceFetch?: typeof fetch;
  /** Base URL of the local chat server API. Defaults to getApiBaseUrl() (§AK Stream 3: saved Backend URL > VITE_API_BASE_URL > '/api/v1'). */
  infoBaseUrl?: string;
  /**
   * P6 gaps (25 Nov 2026) — the signed-in user's signup country
   * (ISO alpha-2, e.g. 'PK' / 'US' / 'GB', from `users.location_country`).
   * App wires `user.locationCountry` in via TurnProcessorContext; the
   * turn processor copies it into every ActionContext it builds.
   * Absent/null = country not known (signed out, or a legacy session):
   * actions fall back to their pre-P6 behaviour and SAY SO (fuel is
   * quoted as Pakistan's price, dollar as USD→PKR) rather than
   * guessing a country. Actions must never invent a per-country
   * price from this field — fuel is Pakistan-only by source, and the
   * dollar action converts only at a rate the server/on-device
   * payload actually carries for the user's currency.
   */
  locationCountry?: string | null;
  /**
   * User-session CSRF token (App wires getUserCsrfToken() in). Sent as
   * `X-CSRF-Token` on non-GET server calls (e.g. the WhatsApp 1:1
   * handoff). Absent in tests — the server then answers 403, which
   * the action reports honestly.
   */
  csrfToken?: string | null;
}

export type ActionOutcome =
  | { status: 'not_connected'; message: string }
  | { status: 'saved_locally'; message: string }
  | { status: 'done_remote'; message: string }
  | { status: 'invalid'; message: string }
  | {
      status: 'needs_confirmation';
      message: string;
      /** The read-back prompt (spoken AND shown — Decisions Q13). */
      prompt: string;
      pending: PendingConfirmation;
    }
  | {
      status: 'done_locally';
      message: string;
      /** `tel:` URL for a confirmed call — App performs the handoff. */
      telUrl?: string;
      /**
       * Channel handoff URL for a confirmed call (Stream 3, §F6):
       * the same URL as `telUrl` for dial-pad calls, a `wa.me` URL
       * for WhatsApp, an `m.me` URL for Facebook. App navigates to it.
       */
      handoffUrl?: string;
      /** Calling channel used for the handoff. */
      channel?: string;
      contactName?: string;
      phone?: string;
      /**
       * §X daily call counter (voice turn flow): remaining call
       * handoffs today / the effective daily limit, from the server
       * (§W counter). Present only when the server counted the
       * handoff; a local offline fallback has neither.
       */
      remaining?: number;
      limit?: number;
      /** Device-clock value for get_time / get_date. */
      value?: string;
    }
  | { status: 'unavailable'; message: string }
  /**
   * An `unknown` turn the AI provider answered (Stream 4). Distinct from
   * 'unavailable' on purpose: a successful AI reply must not be
   * mislabelled as "provider unconfigured" by the App diagnostics stage
   * (turn.ts used to return 'unavailable' for AI success too).
   */
  | { status: 'ai_answered'; message: string };

export interface ActionDefinition {
  /** e.g. 'create_task', 'call_contact', 'stop'. */
  name: string;
  /** Parser kinds that route here. */
  intents: ParsedCommand['kind'][];
  /** True when the action must wait for an explicit yes/no. */
  requiresConfirmation: boolean;
  /** Read-back prompt for the confirmation (per-language). */
  confirmationPrompt: (cmd: ParsedCommand, language?: LanguageId, variant?: ReplyVariant) => string;
  run: (cmd: ParsedCommand, ctx: ActionContext) => ActionOutcome | Promise<ActionOutcome>;
  /** True = runs on-device with no backend (reminder, stop, call-via-tel:). */
  local: boolean;
}

/** True when the user confirmed this exact action + command. */
export function isConfirmed(ctx: ActionContext, actionName: string, cmd: ParsedCommand): boolean {
  const c = ctx.confirmation;
  if (!c || c.action !== actionName) return false;
  return JSON.stringify(c.cmd) === JSON.stringify(cmd);
}
