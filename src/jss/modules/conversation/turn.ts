// @ts-nocheck
/**
 * Turn processor — one user turn, end to end (ULTIMATE MASTER §5.5/§7/§8,
 * Stream S4). `processTurn` is what App calls per final transcript:
 *
 *   parse with context → local action via the registry → AI route via
 *   S7's `routeTurn` when unknown (only when configured, else the honest
 *   "unavailable" reply) → clarification when a follow-up cannot be
 *   resolved → per-language reply text.
 *
 * Order of decisions (binding):
 * 1. A pending confirmation is answered first: yes/no is parsed as a
 *    follow-up against it (design §8.3). Anything else drops the stale
 *    pending confirmation and is parsed as a new command.
 * 2. The local parser ALWAYS runs first. The 9 local intents + greeting
 *    + stop + time/date + call/add-contact never need AI and keep
 *    working offline.
 * 3. Only an `unknown` turn may be routed to AI, and only when a
 *    provider is configured. Otherwise the honest unavailable reply.
 * 4. A follow-up attempt that cannot be resolved gets a clarifying
 *    question ("Which place?") — never a guess.
 *
 * Honesty: `create_reminder` is the one real local write; `set_alarm`
 * is parsed-only (no device alarm — the reply says so); weather / fuel
 * / prayer / summary / focus / task / calendar stay parsed-only with
 * honest "not connected" replies (values are never invented). A call is
 * never placed without confirmation, and the outcome never claims the
 * call connected.
 */
import { DEFAULT_WAKE_PHRASE } from '../settings/admin-settings';
import { getApiBaseUrl } from '../config';
import {
  describeReply,
  dialAmbiguousReply,
  dialAskNumberReply,
  dialChannelNoteReply,
  dialInvalidReply,
  dialNoNotedReply,
  dialReadbackReply,
  dialWrongNumberReply,
  type ReplyVariant,
} from '../command-engine/replies';
import { isDialReadbackYes, isDialWrongNumber, isToolCommandKind, looksLikeFollowUp, parseCommand, resolveAmbiguousChoice, stripWakePhrase, type ParsedCommand } from '../command-engine/parser';
import { parseDialerIntent } from '../../dialer/dialer-intent';
import { DIALER_CONTROL_KINDS } from '../actions/dialer-control';
import {
  DEFAULT_OFFSCREEN_ALLOWLIST,
  OFFSCREEN_OPEN_APP_ACTION,
  isOffscreenAllowed,
  offscreenAppOpenedReply,
  offscreenAppOpenFailedReply,
  offscreenPendingRefusalReply,
  offscreenRefusalReply,
  sanitizeOffscreenAllowlist,
} from '../wake-word/offscreen-allowlist';
import { resolveTurnLanguage } from '../language/detect';
import type { LanguageId, ExtendedLanguageId } from '../language/registry';
import { aiFailureUserMessage, aiUnavailableReply, buildAiRequest, routeTurn } from '../ai/provider';
import type { AiProviderClient } from '../ai/types';
import type { AnswerLayer } from '../ai/answer-layers';
import type { ConversationContext, PendingConfirmation, TurnSource } from './context';
import { recordAssistantTurn, recordUserTurn } from './context';
import { getCachedAnswer, putCachedAnswer, answerCacheKey } from './answer-cache';
import { executeCommand, executeCommandAsync, createDefaultActionContext, type ActionOutcome } from '../actions/registry';
import type { ActionContext } from '../actions/types';
import {
  buildCallHandoff,
  buildNumberHandoff,
  contactStore,
  displayPhone,
  lookupContact,
  normalizePhoneForDial,
  parseDictatedNumber,
  type CallChannel,
  type Contact,
} from '../contacts/contacts';
import { parseDialledDigits } from '../dial/digits';
import { findContactByPhone } from '../dial/phone-lookup';
import { addressPrefix } from '../voice/greeting';
import { dayPart, detectMood, humanizeReply, humanizedGreetingReply, matchHumanizeIntent } from './humanize';
import { ambiguousContactMessage, contactNotFoundMessage } from '../actions/prompts';
import { matchCustomCommand, type CustomCommand } from '../custom-commands';

export interface TurnInput {
  text: string;
  source: TurnSource;
  /**
   * True when this turn came from a background / lock-screen wake
   * (§AH Stream 9): the APK's `wakeWordDetected` native event, or a
   * web Heed detection while the document is hidden. On-screen wake
   * turns carry false, exactly like tap turns. When true, only
   * allowlisted intents may execute — everything else is refused
   * with no side effect (no counter consumed, no action started,
   * no dial attempted).
   */
  offScreen?: boolean;
  /** BCP-47 locale that produced the final transcript, if reported. */
  sttLocale?: string | null;
  /** Device clock override (tests). */
  now?: Date;
}

export interface TurnProcessorContext {
  conversation: ConversationContext;
  wakePhrase?: string;
  /** User's primary language (settings). Default 'en'. §AH: any of the
   *  50 selectable languages; the *response* language resolved from it
   *  is still always a full-coverage LanguageId (see detect.ts). */
  primaryLanguage?: ExtendedLanguageId;
  /** 'same-as-input' (default) or a fixed response language (§AH: any
   *  of the 50; a fixed template-less language falls back with a note). */
  responseLanguage?: 'same-as-input' | ExtendedLanguageId;
  /** AI provider client (S7). Null = no provider. */
  ai?: AiProviderClient | null;
  /** Whether the provider is configured (S7 `status()`). Default false. */
  aiConfigured?: boolean;
  /** Admin sees the credential detail on AI failures; others do not. */
  isAdmin?: boolean;
  /** Dialling default for numbers starting with `0` (PK `+92`). */
  diallingDefault?: string;
  /**
   * Info-backend seam (Stream 7 — weather/prayer/fuel): fetch + base
   * URL for the local chat server's /api/v1/info/* routes, passed into
   * the action context. Defaults to the global fetch + '/api/v1' when
   * absent (same-origin in dev via the Vite proxy and in the packaged
   * build, where the chat server serves the frontend itself).
   */
  infoFetch?: typeof fetch;
  infoBaseUrl?: string;
  /**
   * User-session CSRF token (App wires getUserCsrfToken() in). Passed
   * into the action context so server POST actions (WhatsApp 1:1
   * handoff) can send `X-CSRF-Token`. Absent in tests.
   */
  csrfToken?: string | null;
  /**
   * Owner's name (Stream 3, §E6 — `users.name`, collected at signup).
   * When set, the assistant addresses the owner by name (see
   * modules/voice/greeting.ts). Absent = no name addressing, exactly
   * as before.
   */
  ownerName?: string | null;
  /**
   * P6 gaps (25 Nov 2026) — the signed-in user's signup country
   * (ISO alpha-2 from `users.location_country`). App wires
   * `user.locationCountry` in; processTurn copies it into every
   * ActionContext it builds, so the fuel/dollar voice actions can
   * answer for the user's own country instead of Pakistan's.
   * Absent/null = country not known; actions fall back to their
   * pre-P6 (Pakistan-labelled) answers and say so.
   */
  locationCountry?: string | null;
  /**
   * The caller's voice shortcuts (Stream 3, §E7), fetched from
   * GET /api/v1/shortcuts at login. Checked BEFORE the generic parser:
   * an exact/near phrase match returns the stored response.
   */
  shortcuts?: Array<{ phrase: string; response: string }>;
  /**
   * Admin-defined custom voice commands (§AC-B, migration v26),
   * fetched from GET /api/v1/feature-manager/custom-commands at
   * login. Checked only for `unknown` commands, BEFORE the AI
   * fallback — a parsed local action (step 4) always wins over a
   * custom command. Absent = no custom commands.
   */
  customCommands?: CustomCommand[];
  /**
   * Call-log sink (Stream 3, §F6). App wires this to POST
   * /api/v1/calls/log; every confirmed handoff and every cancelled
   * call is reported here best-effort (a throwing sink never breaks
   * the turn). Absent = no server logging from this turn.
   */
  logCall?: (entry: { contactName: string; number: string; channel: CallChannel; outcome: 'handoff' | 'cancelled' }) => void;
  /**
   * Effective off-screen allowlist (§AH Stream 9), fetched read-only
   * from GET /api/v1/offscreen-allowlist at login. Absent = the
   * DEFAULT_OFFSCREEN_ALLOWLIST. Values are sanitised in processTurn
   * (unknown kinds dropped; a corrupt value fails closed to default).
   */
  offscreenAllowlist?: readonly string[];
  /**
   * Bring the app to the foreground (§AH Stream 9 — the off-screen
   * refusal offers to open the app). App wires this to
   * jssNative.openApp('com.ali.voiceagent'); absent = the offer's yes
   * answers honestly that the app must be opened by tapping its icon.
   */
  openApp?: () => Promise<boolean> | boolean;
}

export interface TurnResult {
  reply: string;
  language: LanguageId;
  variant: ReplyVariant;
  parsed: ParsedCommand;
  outcome: ActionOutcome | null;
  pendingConfirmation: PendingConfirmation | null;
  /** True when the reply fell back to the primary language. */
  fellBack: boolean;
  /** The one-time fallback note, or null. */
  note: string | null;
  /**
   * Local-first layer (Stream 3) that ACTUALLY produced the reply:
   * 'local-action' for every client-side answer (pending-confirmation
   * yes/no, clarification, any local intent — including
   * needs_confirmation prompts), the server's label ('kb' /
   * 'local-model' / 'api') for an AI answer, and null when no layer
   * answered (honest unavailable / failure reply — it is not an
   * answer from any layer). The 7-state machine and wake-word flow
   * are unchanged; this only labels the turn's outcome.
   */
  answerLayer: AnswerLayer | null;
  /**
   * True when this off-screen turn was refused by the allowlist (§AH
   * Stream 9) — nothing ran, no counter was consumed. Always false
   * for on-screen turns.
   */
  offscreenRefused: boolean;
}

export function createTurnProcessorContext(partial: TurnProcessorContext): TurnProcessorContext {
  return { ...partial };
}

/* ------------------------------------------------------------------ */
/* Stream 3 (MASTER FINAL BUILD): shortcuts, calling, owner name.      */
/*                                                                      */
/* Calling flow (§F6 / §E5), as implemented here:                       */
/*   "Ahmed ko call karo" → resolve Ahmed from contacts → ONE prompt   */
/*   that does both jobs the spec asks for: it reads back name +       */
/*   number ("Sir, aap Ahmed ko call karna chahte hain?") AND asks     */
/*   the channel question ("WhatsApp se karun ya dial pad se?") when  */
/*   no channel was named. Answering with a channel name ("WhatsApp")  */
/*   confirms AND selects it; answering "yes" confirms with the        */
/*   dial-pad default; "no" cancels. A channel named up front         */
/*   ("WhatsApp se call karo") is used directly. This keeps the        */
/*   verified ask → yes → tel: flow (conversation.test.ts) intact     */
/*   while adding the §F6 channel question.                            */
/*   The handoff is web-only honesty: tel: / wa.me / m.me — the app   */
/*   never claims to place the call or to know whether it connected.   */
/*   §X (19 Nov 2026): a confirmed dial-pad / WhatsApp call goes     */
/*   through the server's §W handoff endpoint so the daily call       */
/*   counter is consumed exactly once (limit hit → polite message,    */
/*   no handoff). Offline / unsigned-in, the local handoff is the     */
/*   fallback and is NOT counted. An ambiguous name lists every       */
/*   match by NAME ONLY (§AB number-on-ask, 19 Nov 2026) and waits    */
/*   for the user's pick (number, exact name, or ordinal) — never a   */
/*   guess; the numbers are revealed only when the user asks for      */
/*   them ("number kya hai?"). The Facebook channel has no server     */
/*   counter route and stays local + uncounted.                        */
/* ------------------------------------------------------------------ */

/**
 * Platform call capabilities (§F6). `src/modules/platform.ts`
 * (Stream 6) will own these flags; until it lands, the web default
 * is defined HERE: ending/answering a live call is NOT possible from
 * the browser — it is a native (APK) capability. TODO (Stream 6):
 * import canEndCall/canAnswerCall from '../platform' when it exists
 * and delete this local definition.
 */
export const CALL_CAPABILITIES = { canEndCall: false, canAnswerCall: false } as const;

/** Per-conversation call state (channel / dictated-number flow). */
interface PendingCall {
  stage: 'awaiting_confirmation' | 'awaiting_number';
  /** Display name for prompts (contact name, or the digits when dictated). */
  displayName: string;
  /** Raw stored/dictated number. */
  number: string;
  channel?: CallChannel;
  facebookHandle?: string;
  dictated?: boolean;
}

const pendingCalls = new WeakMap<ConversationContext, PendingCall>();

function clearPendingCall(conversation: ConversationContext): void {
  pendingCalls.delete(conversation);
}

/**
 * Per-conversation dictated-number dial state (§Z, 19 Nov 2026).
 * The noted number lives in SESSION memory only (same pattern as the
 * §X pending-disambiguation state above): "dial karo" → ask for the
 * number → the dictated digits are read back → "haan, done, yahi
 * hai" / "ab ise call karo" dials THAT number. Any fresh command
 * drops this state; a "no" cancels it; "galat hai" re-takes the
 * number. Nothing here is ever persisted — clearing the conversation
 * clears the noted number with it.
 */
interface PendingDial {
  stage: 'awaiting_number' | 'awaiting_confirmation';
  /** The dictated digits ('' while the number is still awaited). */
  number: string;
  /** Saved contact name when the number matches one, else null. */
  contactName: string | null;
}

const pendingDials = new WeakMap<ConversationContext, PendingDial>();

function clearPendingDial(conversation: ConversationContext): void {
  pendingDials.delete(conversation);
}

/**
 * Per-conversation ambiguous-contact state (§X): "call Am" matched
 * several similar contacts, so the turn asked which one (each match
 * listed by saved name ONLY — §AB number-on-ask) and waits for the
 * clarification — a number, an exact name, or an ordinal — before
 * dialling anyone. Any fresh command drops this state (see
 * processTurn step 0b); it never survives into an unrelated turn.
 */
interface PendingDisambiguation {
  /** The name the user originally asked for. */
  name: string;
  matches: Contact[];
}

const pendingDisambiguations = new WeakMap<ConversationContext, PendingDisambiguation>();

function clearPendingDisambiguation(conversation: ConversationContext): void {
  pendingDisambiguations.delete(conversation);
}

/**
 * Per-conversation WhatsApp 1:1 ambiguity state (§AB number-on-ask):
 * the last turn's `whatsapp_1to1` action came back invalid from the
 * server (ambiguous name — names only — or not found / limited), so
 * the original request is kept: a follow-up "number kya hai?" /
 * "number batao" re-asks the server (a 409 costs no credit) and
 * reveals the numbers, and a bare number / exact name / ordinal
 * picks that contact and retries the handoff for them only. Any
 * fresh command drops this state; it never survives into an
 * unrelated turn.
 */
interface PendingWhatsAppAmbiguity {
  /** The original parsed whatsapp_1to1 command (waKind + name/phone/text). */
  cmd: Extract<ParsedCommand, { kind: 'whatsapp_1to1' }>;
}

const pendingWhatsAppAmbiguities = new WeakMap<ConversationContext, PendingWhatsAppAmbiguity>();

function clearPendingWhatsAppAmbiguity(conversation: ConversationContext): void {
  pendingWhatsAppAmbiguities.delete(conversation);
}

/** Raw result of re-posting a WhatsApp 1:1 handoff request — tagged
 *  by `kind` so the caller can narrow on it (a bare numeric status
 *  does not discriminate the union). */
type WhatsAppHandoffPost =
  | { kind: 'ok' }
  | { kind: 'ambiguous'; matches: Array<{ name: string; phone: string }>; message: string }
  | { kind: 'error'; status: number; message: string };

/**
 * Re-post the handoff request exactly as the `whatsapp_1to1` action
 * does, but return the raw outcome (status + matches) instead of an
 * ActionOutcome — the §AB follow-up handler needs the server's
 * matches to reveal numbers / resolve a pick. Returns null only when
 * the server cannot be reached at all. A 409 records nothing, so
 * re-asking costs no credit.
 */
async function postWhatsApp1to1Handoff(
  cmd: Extract<ParsedCommand, { kind: 'whatsapp_1to1' }>,
  ctx: TurnProcessorContext,
): Promise<WhatsAppHandoffPost | null> {
  const fetchFn = ctx.infoFetch ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) return null;
  const baseUrl = ctx.infoBaseUrl ?? getApiBaseUrl();
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/social/whatsapp-1to1/handoff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(ctx.csrfToken ? { 'X-CSRF-Token': ctx.csrfToken } : {}),
      },
      body: JSON.stringify({
        kind: cmd.waKind,
        phone: cmd.phone ?? undefined,
        contactName: cmd.name ?? undefined,
        text: cmd.text ?? undefined,
      }),
    });
  } catch {
    return null;
  }
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 200 && body?.handoff) return { kind: 'ok' };
  if (res.status === 409) {
    const matches = Array.isArray(body?.error?.matches)
      ? body.error.matches
        .filter((m: any) => m && typeof m.name === 'string' && typeof m.phone === 'string')
        .map((m: any) => ({ name: m.name, phone: m.phone }))
      : [];
    return { kind: 'ambiguous', matches, message: body?.error?.message ?? 'Kaun sa contact?' };
  }
  return { kind: 'error', status: res.status, message: body?.error?.message ?? 'WhatsApp chat nahi khol saka — dobara koshish karain.' };
}

/** "Which one?" listing every match by saved NAME ONLY (§AB
 *  number-on-ask, 19 Nov 2026) — the numbers are revealed only when
 *  the user asks for them. Never a bare guess, never a number
 *  volunteered. */
function ambiguousContactMessageNamesOnly(matches: Contact[], language: LanguageId, variant: ReplyVariant): string {
  return ambiguousContactMessage(
    matches.map((c) => c.name),
    language,
    variant,
  );
}

const CHANNEL_LABELS: Record<LanguageId, Record<CallChannel, string>> = {
  en: { whatsapp: 'WhatsApp', facebook: 'Facebook', dialpad: 'the dial pad', tel: 'the dial pad' },
  ur: { whatsapp: 'WhatsApp', facebook: 'Facebook', dialpad: 'dial pad', tel: 'dial pad' },
  pa: { whatsapp: 'WhatsApp', facebook: 'Facebook', dialpad: 'dial pad', tel: 'dial pad' },
  hi: { whatsapp: 'WhatsApp', facebook: 'Facebook', dialpad: 'dial pad', tel: 'dial pad' },
  ar: { whatsapp: 'واتساب', facebook: 'فيسبوك', dialpad: 'لوحة الاتصال', tel: 'لوحة الاتصال' },
  it: { whatsapp: 'WhatsApp', facebook: 'Facebook', dialpad: 'il tastierino', tel: 'il tastierino' },
};

function channelLabel(channel: CallChannel, language: LanguageId): string {
  return CHANNEL_LABELS[language]?.[channel] ?? channel;
}

/**
 * Shortcut matching (§E7): exact match on the normalised phrase, or a
 * near match where one side is a word-boundary prefix of the other
 * ("good morning" matches "good morning please", "good" matches the
 * "good morning" shortcut). Normalisation: lowercase, collapsed
 * spaces, trailing punctuation stripped.
 */
export function matchShortcut(
  shortcuts: Array<{ phrase: string; response: string }> | undefined | null,
  text: string,
): { phrase: string; response: string } | null {
  if (!Array.isArray(shortcuts) || shortcuts.length === 0) return null;
  const norm = (s: string): string =>
    s.trim().toLowerCase().replace(/[?!.,]+$/g, '').replace(/\s+/g, ' ').trim();
  const target = norm(text);
  if (!target) return null;
  for (const s of shortcuts) {
    if (norm(s.phrase) === target) return s;
  }
  for (const s of shortcuts) {
    const p = norm(s.phrase);
    if (!p) continue;
    if (target.startsWith(`${p} `) || p.startsWith(`${target} `)) return s;
  }
  return null;
}

/** "WhatsApp se" / "Facebook se" / "dial pad se" in the utterance. */
export function parseChannel(text: string): CallChannel | null {
  const t = ` ${text.toLowerCase()} `;
  if (/\bwhatsapp\b/.test(t)) return 'whatsapp';
  if (/\bfacebook\b/.test(t)) return 'facebook';
  if (/\b(dial\s*pad|dialpad|dialer|normal call|aam contact)\b/.test(t)) return 'dialpad';
  return null;
}

/**
 * A call command that already names its channel ("Ahmed ko WhatsApp se
 * call karo" / "call Ahmed on WhatsApp"): strip the channel phrase and
 * re-parse — the generic parser then yields the plain call_contact.
 */
export function parseChannelCallCommand(
  text: string,
  wakePhrase: string,
  conversation: ConversationContext,
  now: Date,
): { name: string; channel: CallChannel } | null {
  const channel = parseChannel(text);
  if (!channel) return null;
  // Strip the channel phrase in either word order ("WhatsApp se" or
  // "on WhatsApp") so the generic parser sees the plain call command.
  const cleaned = text
    .replace(/\b(se|par|pe|on|via)\s+whatsapp\b/gi, ' ')
    .replace(/\bwhatsapp\s+(se|par|pe|on|via)?\b/gi, ' ')
    .replace(/\b(se|par|pe|on|via)\s+facebook\b/gi, ' ')
    .replace(/\bfacebook\s+(se|par|pe|on|via)?\b/gi, ' ')
    .replace(/\b(se|par|pe|on|via)\s+(dial\s*pad|dialpad|dialer|normal call|aam contact)\b/gi, ' ')
    .replace(/\b(dial\s*pad|dialpad|dialer|normal call|aam contact)\s+(se|par|pe|on|via)?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned === text.trim()) return null;
  const parsed = parseCommand(cleaned, wakePhrase, conversation, now);
  if (parsed.kind !== 'call_contact') return null;
  return { name: parsed.name, channel };
}

const END_CALL_RES = [
  /\bkaat\s*do\b/, /\bkat\s*do\b/, /\bcall\s+(cut|end|band)\b/, /\bend\s+(the\s+)?call\b/,
  /\bcall\s+kaat\b/, /کال\s*کاٹ/, /کال\s*بند/,
];

const ANSWER_CALL_RES = [
  /\bcall\s+(pick|utha|answer)\b/, /\bpick\s+(up\s+)?(the\s+)?call\b/, /\banswer\s+(the\s+)?call\b/,
  /کال\s*اٹھا/,
];

export function isEndCallRequest(text: string): boolean {
  const t = text.toLowerCase();
  return END_CALL_RES.some((re) => re.test(t));
}

export function isAnswerCallRequest(text: string): boolean {
  const t = text.toLowerCase();
  return ANSWER_CALL_RES.some((re) => re.test(t));
}

const DICTATE_COMMAND_RES = [
  /\b(mobile\s+)?number\s+(note\s*karo|note\s*kar\s*lo|likh\s*lo|likho)\b/,
  /\bnote\s*karo\b.*\b(number|mobile)\b/,
];

const DICTATE_DROP_WORDS = new Set([
  // NOTE: "do" is NOT dropped — in Roman Urdu "do" is the digit 2.
  'mobile', 'number', 'note', 'karo', 'kar', 'lo', 'likh', 'likho', 'use', 'bhi',
  'call', 'karni', 'hai', 'please', 'zara', 'aur',
]);

export function looksLikeDictatedNumberCommand(text: string): boolean {
  return DICTATE_COMMAND_RES.some((re) => re.test(text.toLowerCase()));
}

function stripDictationCommandWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s+]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !DICTATE_DROP_WORDS.has(w))
    .join(' ');
}

const CHANNEL_ASK: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: 'Should I call on WhatsApp or the dial pad?' },
  ur: { script: 'واٹس ایپ سے کروں یا ڈائل پیڈ سے؟', roman: 'WhatsApp se karun ya dial pad se?' },
  pa: { script: 'WhatsApp to karaan ya dial pad to?' },
  hi: { script: 'WhatsApp se karoon ya dial pad se?' },
  ar: { script: 'هل أتصل عبر واتساب أم لوحة الاتصال؟' },
  it: { script: 'Chiamo su WhatsApp o con il tastierino?' },
};

function pickTable(
  table: Record<LanguageId, { script: string; roman?: string }>,
  language: LanguageId,
  variant: ReplyVariant,
): string {
  const entry = table[language] ?? table.en;
  if (variant === 'roman' && entry.roman) return entry.roman;
  return entry.script;
}

/**
 * Confirmation + channel question in one prompt (channel unspecified):
 * the NAME only (§AB number-on-ask, 19 Nov 2026 — the number is
 * revealed only when the user asks for it), then the channel choice.
 */
function callAskPrompt(
  name: string,
  language: LanguageId,
  variant: ReplyVariant,
  ownerName?: string | null,
): string {
  const addr = addressPrefix(ownerName, language, variant);
  const ask = pickTable(CHANNEL_ASK, language, variant);
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `${addr}Main "${name}" ko call karoon? ${ask}`
        : `${addr}کیا میں "${name}" کو کال کروں؟ ${ask}`;
    case 'pa':
      return `${addr}Main "${name}" nu call karaan? ${ask}`;
    case 'hi':
      return `${addr}Main "${name}" ko call karoon? ${ask}`;
    case 'ar':
      return `${addr}هل أتصل بـ"${name}"؟ ${ask}`;
    case 'it':
      return `${addr}Chiamo "${name}"? ${ask}`;
    default:
      return `${addr}Should I call "${name}"? ${ask}`;
  }
}

/** Confirmation prompt when the channel is already known (name only — §AB number-on-ask). */
function callConfirmPrompt(
  name: string,
  channel: CallChannel,
  language: LanguageId,
  variant: ReplyVariant,
  ownerName?: string | null,
): string {
  const addr = addressPrefix(ownerName, language, variant);
  const label = channelLabel(channel, language);
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `${addr}Main "${name}" ko ${label} se call karoon?`
        : `${addr}کیا میں "${name}" کو ${label} سے کال کروں؟`;
    case 'pa':
      return `${addr}Main "${name}" nu ${label} to call karaan?`;
    case 'hi':
      return `${addr}Main "${name}" ko ${label} se call karoon?`;
    case 'ar':
      return `${addr}هل أتصل بـ"${name}" عبر ${label}؟`;
    case 'it':
      return `${addr}Chiamo "${name}" con ${label}?`;
    default:
      return `${addr}Should I call "${name}" via ${label}?`;
  }
}

/** Done message after the handoff — always the web honesty note. */
function callDoneReply(
  displayName: string,
  shown: string,
  channel: CallChannel,
  language: LanguageId,
  variant: ReplyVariant,
): string {
  const label = channelLabel(channel, language);
  const noteEn = "The call itself is handled by your phone — I can't hear whether it connected.";
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `${label} khol raha hoon: "${displayName}" (${shown}). Call aap ke phone par handle hogi — main nahi sun sakta ke call lagi ya nahi.`
        : `${label} کھول رہا ہوں: "${displayName}" (${shown})۔ کال آپ کے فون پر ہینڈل ہوگی — میں نہیں سن سکتا کہ کال لگی یا نہیں۔`;
    case 'pa':
      return `${label} khol reha haan: "${displayName}" (${shown}). Call tuhade phone te handle hovegi — main nahi sun sakda ke call lagi ya nahi.`;
    case 'hi':
      return `${label} khol raha hoon: "${displayName}" (${shown}). Call aap ke phone par handle hogi — main nahi sun sakta ke call lagi ya nahi.`;
    case 'ar':
      return `أفتح ${label} للاتصال بـ"${displayName}" (${shown}). المكالمة نفسها تتم عبر هاتفك — لا أستطيع أن أسمع ما إذا تم الاتصال.`;
    case 'it':
      return `Apro ${label} per "${displayName}" (${shown}). La chiamata è gestita dal tuo telefono — non posso sentire se è stata connessa.`;
    default:
      return `Opening ${label} for "${displayName}" (${shown}). ${noteEn}`;
  }
}

const END_CALL_WEB: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: "I can't end a call from the web — the call lives in your phone's dialer. Ending calls by voice works in the Android app (APK)." },
  ur: { script: 'میں ویب سے کال نہیں کاٹ سکتا — کال آپ کے فون کے ڈائلر میں ہے۔ کال کاٹنا APK (Android app) میں ہوگا۔', roman: 'Main web se call nahi kaat sakta — call aap ke phone ke dialer mein hai. Call kaatna APK (Android app) mein hoga.' },
  pa: { script: 'Main web to call nahi kaat sakda — call tuhade phone de dialer vich hai. Call kaatna APK vich hovega.' },
  hi: { script: 'Main web se call nahi kaat sakta — call aap ke phone ke dialer mein hai. Call kaatna APK mein hoga.' },
  ar: { script: 'لا أستطيع إنهاء مكالمة من الويب — المكالمة في تطبيق الاتصال بهاتفك. إنهاء المكالمات بالصوت يعمل في تطبيق أندرويد (APK).' },
  it: { script: 'Non posso terminare una chiamata dal web — la chiamata è nel tastierino del telefono. Terminare le chiamate vocalmente funziona nell’app Android (APK).' },
};

const ANSWER_CALL_WEB: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: "I can't answer a call from the web — the incoming call lives in your phone's dialer. Answering calls by voice works in the Android app (APK)." },
  ur: { script: 'میں ویب سے کال نہیں اٹھا سکتا — آنے والی کال آپ کے فون کے ڈائلر میں ہے۔ کال اٹھانا APK (Android app) میں ہوگا۔', roman: 'Main web se call nahi utha sakta — aanay wali call aap ke phone ke dialer mein hai. Call uthana APK (Android app) mein hoga.' },
  pa: { script: 'Main web to call nahi utha sakda — aan wali call tuhade phone de dialer vich hai. Call uthana APK vich hovega.' },
  hi: { script: 'Main web se call nahi utha sakta — aane wali call aap ke phone ke dialer mein hai. Call uthana APK mein hoga.' },
  ar: { script: 'لا أستطيع الرد على مكالمة من الويب — المكالمة الواردة في تطبيق الاتصال بهاتفك. الرد على المكالمات بالصوت يعمل في تطبيق أندرويد (APK).' },
  it: { script: 'Non posso rispondere a una chiamata dal web — la chiamata in arrivo è nel tastierino del telefono. Rispondere vocalmente funziona nell’app Android (APK).' },
};

const ASK_NUMBER: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: 'Please say the number — I will put it on the dial pad.' },
  ur: { script: 'نمبر بول دیں — میں ڈائل پیڈ پر لکھ دوں گا۔', roman: 'Number bol dein — main dial pad par likh doon ga.' },
  pa: { script: 'Number bol deo — main dial pad te likh davanga.' },
  hi: { script: 'Number bol dein — main dial pad par likh doon ga.' },
  ar: { script: 'من فضلك قل الرقم — سأضعه على لوحة الاتصال.' },
  it: { script: 'Dimmi il numero — lo metto sul tastierino.' },
};

function dictatedConfirmPrompt(
  digits: string,
  language: LanguageId,
  variant: ReplyVariant,
  ownerName?: string | null,
): string {
  const addr = addressPrefix(ownerName, language, variant);
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `${addr}Maine ${digits} number dial pad par likh diya hai. Kya isi number par call karun?`
        : `${addr}میں نے ${digits} نمبر ڈائل پیڈ پر لکھ دیا ہے۔ کیا اسی نمبر پر کال کروں؟`;
    case 'pa':
      return `${addr}Main ${digits} number dial pad te likh ditta hai. Ki is number te call karaan?`;
    case 'hi':
      return `${addr}Maine ${digits} number dial pad par likh diya hai. Kya isi number par call karun?`;
    case 'ar':
      return `${addr}وضعت الرقم ${digits} على لوحة الاتصال. هل أتصل بهذا الرقم؟`;
    case 'it':
      return `${addr}Ho messo il numero ${digits} sul tastierino. Chiamo questo numero?`;
    default:
      return `${addr}I've put ${digits} on the dial pad. Should I call this number?`;
  }
}

type FinishFn = (
  reply: string,
  parsed: ParsedCommand,
  outcome: ActionOutcome | null,
  answerLayer: AnswerLayer | null,
) => TurnResult;

/**
 * Start the call flow for a resolved name: look the contact up (never
 * a guess — not-found / ambiguous are honest replies), then ask the
 * combined confirmation + channel question (or the channel-specific
 * confirmation when the channel is already known).
 */
function startCallFlow(
  name: string,
  channel: CallChannel | undefined,
  ctx: TurnProcessorContext,
  language: LanguageId,
  variant: ReplyVariant,
  finish: FinishFn,
): TurnResult {
  const lookup = lookupContact(name);
  if (lookup.kind === 'not-found') {
    const message = contactNotFoundMessage(name, language, variant);
    return finish(message, { kind: 'call_contact', name }, { status: 'invalid', message }, 'local-action');
  }
  if (lookup.kind === 'ambiguous') {
    // §AB number-on-ask: list EVERY match by NAME ONLY, and wait
    // for the clarification (number / exact name / ordinal) — the
    // user picks, the agent never guesses. Numbers are revealed
    // only when the user asks for them.
    pendingDisambiguations.set(ctx.conversation, { name, matches: lookup.matches });
    const message = ambiguousContactMessageNamesOnly(lookup.matches, language, variant);
    return finish(message, { kind: 'call_contact', name }, { status: 'invalid', message }, 'local-action');
  }
  return startCallFlowForContact(lookup.contact, channel, ctx, language, variant, finish);
}

/**
 * Start the call flow for an already-resolved contact (a fresh
 * lookup, or the contact the user picked from an ambiguous list).
 * The confirmation prompt names the saved contact ONLY (§AB
 * number-on-ask — "Bilal ko call karni hai, kya main ab kar
 * dun?"), so the user confirms the contact; the number is revealed
 * only when the user asks for it ("number kya hai?").
 */
function startCallFlowForContact(
  contact: Contact,
  channel: CallChannel | undefined,
  ctx: TurnProcessorContext,
  language: LanguageId,
  variant: ReplyVariant,
  finish: FinishFn,
): TurnResult {
  // A fresh contact call drops any stale dial state (§Z).
  clearPendingDial(ctx.conversation);
  // §AB number-on-ask: the prompt names the contact ONLY — the
  // number is revealed only when the user asks for it.
  const prompt = channel
    ? callConfirmPrompt(contact.name, channel, language, variant, ctx.ownerName)
    : callAskPrompt(contact.name, language, variant, ctx.ownerName);
  pendingCalls.set(ctx.conversation, {
    stage: 'awaiting_confirmation',
    displayName: contact.name,
    number: contact.phone,
    channel,
    facebookHandle: contact.facebookHandle,
  });
  const cmd: ParsedCommand = { kind: 'call_contact', name: contact.name };
  const pending: PendingConfirmation = { action: 'call_contact', prompt, cmd, createdAt: Date.now() };
  ctx.conversation.pendingConfirmation = pending;
  return finish(prompt, cmd, { status: 'needs_confirmation', message: prompt, prompt, pending }, 'local-action');
}

/**
 * §X — consume the server daily call counter for one CONFIRMED call.
 *
 * The voice flow asks the §W endpoint for the handoff instead of
 * building the tel:/wa.me URL locally: POST
 * /api/v1/social/whatsapp-1to1/handoff { kind: 'call', phone,
 * contactName, channel } — the server resolves the target, enforces
 * the 10/day limit, records exactly one row, and returns the link.
 * Returns null ONLY when the server cannot be reached at all (no
 * fetch, or the fetch threw — offline / unsigned-in client); the
 * caller then falls back to the local handoff so a voice call still
 * works offline, and says so in the report — the counter only counts
 * handoffs the server saw. A 429 is NOT a fallback: the limit is
 * hit, so there is no handoff at all.
 */
type CountedCallResult =
  | { ok: true; url: string; remaining: number; limit: number; contactName: string; phone: string }
  | { ok: false; kind: 'daily_limit' | 'resolve' | 'unavailable'; message: string }
  | null;

async function requestCountedCallHandoff(
  call: PendingCall,
  channel: CallChannel,
  ctx: TurnProcessorContext,
): Promise<CountedCallResult> {
  const fetchFn = ctx.infoFetch ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) return null;
  const baseUrl = ctx.infoBaseUrl ?? getApiBaseUrl();
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/social/whatsapp-1to1/handoff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(ctx.csrfToken ? { 'X-CSRF-Token': ctx.csrfToken } : {}),
      },
      body: JSON.stringify({
        kind: 'call',
        phone: call.number,
        contactName: call.dictated ? undefined : call.displayName,
        channel: channel === 'whatsapp' ? 'whatsapp' : 'sim',
      }),
    });
  } catch {
    return null;
  }
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 200 && body?.handoff) {
    const h = body.handoff;
    const url = h.telUrl ?? h.chatUrl ?? null;
    if (!url) return { ok: false, kind: 'unavailable', message: 'Call ka link nahi ban saka — dobara koshish karain.' };
    return {
      ok: true,
      url,
      remaining: typeof h.remaining === 'number' ? h.remaining : -1,
      limit: typeof h.limit === 'number' ? h.limit : -1,
      contactName: h.contactName ?? call.displayName,
      phone: h.phone ?? call.number,
    };
  }
  if (res.status === 429) {
    return { ok: false, kind: 'daily_limit', message: body?.error?.message ?? 'Aaj ki call limit khatam ho gayi hai — kal phir koshish karein.' };
  }
  if (res.status === 404 || res.status === 409) {
    return { ok: false, kind: 'resolve', message: body?.error?.message ?? 'Contact nahi mila — pehle contact save karain, ya seedha number likhain.' };
  }
  return { ok: false, kind: 'unavailable', message: body?.error?.message ?? 'Server se rabta nahi ho raha — call handoff nahi ban saka.' };
}

/**
 * Complete a confirmed call: build the handoff URL for the channel
 * (never a placed call — the web only hands off) and report it. A
 * handoff that cannot be built (Facebook with no stored handle) is an
 * honest reply, not a guessed URL.
 *
 * §X: for the dial-pad (SIM) and WhatsApp channels the handoff goes
 * through the server so the daily call counter is consumed exactly
 * once per confirmed call; a limit-hit confirmation returns the
 * polite limit message with NO handoff. The Facebook channel has no
 * server counter route, so it still hands off locally (and is NOT
 * counted — see the docs). When the server is unreachable the local
 * handoff is used as a fallback so the call still works offline.
 */
async function completeCallHandoff(
  call: PendingCall,
  channel: CallChannel,
  ctx: TurnProcessorContext,
  language: LanguageId,
  variant: ReplyVariant,
  finish: FinishFn,
): Promise<TurnResult> {
  const parsed: ParsedCommand = { kind: 'call_contact', name: call.displayName };
  // Facebook has no §W counter route — local handoff, uncounted.
  if (channel === 'facebook') {
    const handoff = call.dictated
      ? buildNumberHandoff(call.number, channel, ctx.diallingDefault)
      : buildCallHandoff({ phone: call.number, facebookHandle: call.facebookHandle }, channel, ctx.diallingDefault);
    if (!handoff.ok) {
      return finish(handoff.reason, parsed, { status: 'invalid', message: handoff.reason }, 'local-action');
    }
    return finishCallHandoff(call, channel, handoff.url, ctx, language, variant, finish, null);
  }
  const counted = await requestCountedCallHandoff(call, channel, ctx);
  if (counted === null) {
    // Server unreachable (offline / not signed in): local handoff so
    // the voice call still works — this handoff is NOT counted.
    const handoff = call.dictated
      ? buildNumberHandoff(call.number, channel, ctx.diallingDefault)
      : buildCallHandoff({ phone: call.number, facebookHandle: call.facebookHandle }, channel, ctx.diallingDefault);
    if (!handoff.ok) {
      return finish(handoff.reason, parsed, { status: 'invalid', message: handoff.reason }, 'local-action');
    }
    return finishCallHandoff(call, channel, handoff.url, ctx, language, variant, finish, null);
  }
  if (!counted.ok) {
    // Limit hit (or an unresolvable contact): NO handoff, NO log —
    // the user is told plainly and nothing is dialled.
    const status = counted.kind === 'daily_limit' ? 'unavailable' : 'invalid';
    return finish(counted.message, parsed, { status, message: counted.message }, 'local-action');
  }
  return finishCallHandoff(call, channel, counted.url, ctx, language, variant, finish, {
    remaining: counted.remaining,
    limit: counted.limit,
    contactName: counted.contactName,
    phone: counted.phone,
  });
}

/** Shared tail of completeCallHandoff: done reply + log + outcome. */
function finishCallHandoff(
  call: PendingCall,
  channel: CallChannel,
  url: string,
  ctx: TurnProcessorContext,
  language: LanguageId,
  variant: ReplyVariant,
  finish: FinishFn,
  counted: { remaining: number; limit: number; contactName: string; phone: string } | null,
): TurnResult {
  const parsed: ParsedCommand = { kind: 'call_contact', name: call.displayName };
  const shown = displayPhone(counted?.phone ?? call.number);
  const reply = callDoneReply(counted?.contactName ?? call.displayName, shown, channel, language, variant);
  try {
    ctx.logCall?.({ contactName: counted?.contactName ?? call.displayName, number: counted?.phone ?? call.number, channel, outcome: 'handoff' });
  } catch {
    /* call logging never breaks the turn */
  }
  const outcome: ActionOutcome = {
    status: 'done_locally',
    message: reply,
    telUrl: url,
    handoffUrl: url,
    channel,
    contactName: counted?.contactName ?? call.displayName,
    phone: normalizePhoneForDial(counted?.phone ?? call.number, ctx.diallingDefault),
    ...(counted && counted.remaining >= 0 ? { remaining: counted.remaining, limit: counted.limit } : {}),
  };
  return finish(reply, parsed, outcome, 'local-action');
}

/* ------------------------------------------------------------------ */
/* Dictated-number dial flow (§Z, 19 Nov 2026).                        */
/*                                                                      */
/* "Hey Ali, dial karo" → greet by name, ask for the number → the     */
/* user dictates digits → READ BACK the number ("sun lein, aap ne ye  */
/* likhwaya: 0312…", naming the saved contact when the number         */
/* matches one) → "haan, done, yahi hai" / "ab ise call karo" dials   */
/* it through the counted §W handoff (one `call` credit, exactly      */
/* once — completeCallHandoff below). A wrong / incomplete / invalid   */
/* number is re-asked, never dialled; a "no" cancels; "galat hai"     */
/* re-takes the number. The read-back IS the confirmation — there is   */
/* no separate screen or button. The noted number lives in the         */
/* session-only pendingDial state above.                               */
/* ------------------------------------------------------------------ */

/**
 * Read a dictated number back and wait for the yes: sets the
 * session-only pendingDial (awaiting_confirmation) AND the
 * conversation pendingConfirmation (action 'dial_number'), so the
 * next turn is answered as a follow-up against this read-back.
 */
function startDialReadback(
  digits: string,
  ctx: TurnProcessorContext,
  language: LanguageId,
  variant: ReplyVariant,
  finish: FinishFn,
): TurnResult {
  const contact = findContactByPhone(contactStore, digits);
  const contactName = contact?.name ?? null;
  const reply = dialReadbackReply(digits, contactName, language, variant, ctx.ownerName);
  pendingDials.set(ctx.conversation, { stage: 'awaiting_confirmation', number: digits, contactName });
  const cmd: ParsedCommand = { kind: 'dial_number', digits };
  const pendingConfirmation: PendingConfirmation = { action: 'dial_number', prompt: reply, cmd, createdAt: Date.now() };
  ctx.conversation.pendingConfirmation = pendingConfirmation;
  return finish(reply, cmd, { status: 'needs_confirmation', message: reply, prompt: reply, pending: pendingConfirmation }, 'local-action');
}

/**
 * Start (or continue) the dial flow for a parsed `dial_number`
 * command. A fresh dial drops any stale call / disambiguation state.
 * `refersToNoted` ("ab ise call karo") dials the number noted
 * earlier this session — or says honestly that nothing is noted.
 * Digits in the same utterance go straight to the read-back; no
 * digits yet (or a garbled / ambiguous dictation) waits for the
 * number, with the specific re-ask for what was heard.
 */
async function startDialFlow(
  parsed: Extract<ParsedCommand, { kind: 'dial_number' }>,
  rawText: string,
  wakePhrase: string,
  ctx: TurnProcessorContext,
  language: LanguageId,
  variant: ReplyVariant,
  finish: FinishFn,
): Promise<TurnResult> {
  clearPendingCall(ctx.conversation);
  clearPendingDisambiguation(ctx.conversation);
  if (parsed.refersToNoted) {
    const noted = pendingDials.get(ctx.conversation);
    if (noted?.stage === 'awaiting_confirmation') {
      // "Ab ise call karo" = yes to the read-back just given.
      ctx.conversation.pendingConfirmation = null;
      clearPendingDial(ctx.conversation);
      const call: PendingCall = {
        stage: 'awaiting_confirmation',
        displayName: noted.contactName ?? noted.number,
        number: noted.number,
        dictated: true,
      };
      return await completeCallHandoff(call, 'dialpad', ctx, language, variant, finish);
    }
    const reply = dialNoNotedReply(language, variant, ctx.ownerName);
    return finish(reply, parsed, null, 'local-action');
  }
  if (parsed.digits) {
    return startDialReadback(parsed.digits, ctx, language, variant, finish);
  }
  // No digits yet (or a garbled / ambiguous dictation in the same
  // turn): re-parse the raw text for the specific reason, then wait
  // for the number.
  const bareText = stripWakePhrase(rawText, wakePhrase);
  const heard = parseDialledDigits(stripDictationCommandWords(bareText));
  pendingDials.set(ctx.conversation, { stage: 'awaiting_number', number: '', contactName: null });
  if (heard.ok) {
    // The raw text held digits the parser's normalised pass missed
    // (e.g. command words the normaliser kept) — read them back.
    return startDialReadback(heard.digits, ctx, language, variant, finish);
  }
  if (heard.reason === 'ambiguous_group') {
    const reply = dialAmbiguousReply(language, variant, ctx.ownerName);
    return finish(reply, parsed, null, 'local-action');
  }
  if (heard.reason === 'too_short' || heard.reason === 'too_long') {
    const reply = dialInvalidReply(language, variant, ctx.ownerName);
    return finish(reply, parsed, null, 'local-action');
  }
  const reply = dialAskNumberReply(language, variant, ctx.ownerName);
  return finish(reply, parsed, null, 'local-action');
}

/* ------------------------------------------------------------------ */
/* Yes / no (confirmation answers). Exact-phrase match on the          */
/* normalised transcript — a "yes" inside a longer command is not an  */
/* answer. "no" here is a DECLINE, not the stop intent: the turn      */
/* processor checks a pending confirmation before parsing.             */
/* ------------------------------------------------------------------ */

const YES_PHRASES = new Set([
  'yes', 'yeah', 'yep', 'yup', 'sure', 'ok', 'okay', 'please do', 'do it', 'go ahead',
  'haan', 'han', 'ji', 'theek hai', 'kar do', 'karo',
  'ہاں', 'جی', 'ٹھیک ہے', 'کر دو',
  'hanji', 'हाँ', 'जी',
  'نعم', 'sì', 'si', 'certo', 'va bene',
]);

const NO_PHRASES = new Set([
  'no', 'nope', 'no thanks', "don't", 'dont', 'cancel', 'never mind',
  'nahi', 'nahin', 'na', 'mat karo',
  'نہیں', 'نہ', 'مت کرو',
  'नहीं', 'न',
  'لا', 'non',
]);

function bareWords(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[?!.,]+$/, '').trim();
}

function isYes(text: string): boolean {
  return YES_PHRASES.has(bareWords(text));
}

function isNo(text: string): boolean {
  return NO_PHRASES.has(bareWords(text));
}

/* ------------------------------------------------------------------ */
/* Number-on-ask (§AB, 19 Nov 2026 — Ali, binding).                    */
/*                                                                      */
/* In contact-name dial flows the agent announces the NAME only by     */
/* default; the NUMBER is revealed ONLY when the client explicitly     */
/* asks ("number kya hai?" / "number batao" / "kis number par?" /     */
/* EN equivalents). The §Z dictated-number read-back is UNCHANGED:    */
/* reading back the dictated digits IS the confirmation of what the   */
/* user said (plus the contact name when the number matches one).     */
/* ------------------------------------------------------------------ */

const NUMBER_ASK_RES: RegExp[] = [
  /\bnumber\s+(kya\s+hai|kya\s+he|batao|dikhao|hai)\b/,
  /\b(kya|kis)\s+number\b/,
  /\bkis\s+number\s+par\b/,
  /\bnumber\s+(please|dikha|bata)\b/,
  /\bwhat(?:'s| is)\s+the\s+number\b/,
  /\bshow\s+(me\s+)?the\s+number\b/,
  /\btell\s+me\s+the\s+number\b/,
  /نمبر\s*کیا\s*ہے/,
  /نمبر\s*بتاؤ/,
  /نمبر\s*دکھاؤ/,
  /کس\s*نمبر/,
];

/** True when the turn explicitly asks for a phone number. */
export function isNumberAsk(text: string): boolean {
  const t = text.trim().toLowerCase();
  return NUMBER_ASK_RES.some((re) => re.test(t));
}

/** One contact's number, revealed because the user asked for it. */
function numberRevealMessage(
  name: string,
  shown: string,
  language: LanguageId,
  variant: ReplyVariant,
): string {
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `"${name}" ka number ${shown} hai.`
        : `"${name}" کا نمبر ${shown} ہے۔`;
    case 'pa':
      return `"${name}" da number ${shown} hai.`;
    case 'hi':
      return `"${name}" ka number ${shown} hai.`;
    case 'ar':
      return `رقم "${name}" هو ${shown}.`;
    case 'it':
      return `Il numero di "${name}" è ${shown}.`;
    default:
      return `"${name}"'s number is ${shown}.`;
  }
}

/** Every match's number, revealed because the user asked for them. */
function numbersRevealMessage(
  matches: Array<{ name: string; phone: string }>,
  language: LanguageId,
  variant: ReplyVariant,
): string {
  const list = matches.map((m) => `"${m.name}" — ${displayPhone(m.phone)}`).join(', ');
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Numbers ye hain: ${list}.`
        : `نمبر یہ ہیں: ${list}۔`;
    case 'pa':
      return `Numbers eh ne: ${list}.`;
    case 'hi':
      return `Numbers ye hain: ${list}.`;
    case 'ar':
      return `الأرقام هي: ${list}.`;
    case 'it':
      return `I numeri sono: ${list}.`;
    default:
      return `The numbers are: ${list}.`;
  }
}

/** The match whose saved name appears in the turn text, if any. */
function findMatchNamedInText<T extends { name: string }>(text: string, matches: T[]): T | null {
  const lower = ` ${text.trim().toLowerCase().replace(/\s+/g, ' ')} `;
  for (const m of matches) {
    const name = m.name.trim().toLowerCase();
    if (name && lower.includes(` ${name} `)) return m;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Short turn-level replies that have no S6 template (clarification,   */
/* confirmation cancelled). Kept here, next to the flow that speaks    */
/* them — not in the parser's reply tables.                            */
/* ------------------------------------------------------------------ */

const CANCEL_REPLIES: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: "OK — I won't do that." },
  ur: { script: 'ٹھیک ہے — میں یہ نہیں کروں گا۔', roman: "Theek hai — main yeh nahi karoon ga." },
  pa: { script: 'Theek hai — main eh nahi karanga.' },
  hi: { script: 'Theek hai — main yeh nahi karoonga.' },
  ar: { script: 'حسنا — لن أفعل ذلك.' },
  it: { script: 'Va bene — non lo farò.' },
};

const CLARIFY_PLACE_REPLIES: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: 'Which place?' },
  ur: { script: 'کس جگہ؟', roman: 'Kis jagah?' },
  pa: { script: 'Kehri jagah?' },
  hi: { script: 'Kis jagah?' },
  ar: { script: 'أي مكان؟' },
  it: { script: 'Quale luogo?' },
};

function pickReply(
  table: Record<LanguageId, { script: string; roman?: string }>,
  language: LanguageId,
  variant: ReplyVariant,
): string {
  const entry = table[language] ?? table.en;
  if (variant === 'roman' && entry.roman) return entry.roman;
  return entry.script;
}

export async function processTurn(
  input: TurnInput,
  ctx: TurnProcessorContext,
): Promise<TurnResult> {
  const conversation = ctx.conversation;
  const wakePhrase = ctx.wakePhrase ?? DEFAULT_WAKE_PHRASE;
  const primaryLanguage = ctx.primaryLanguage ?? 'en';
  const now = input.now ?? new Date();

  // Resolve the response language FIRST (S6 policy): the user turn is
  // recorded in the language the reply will use.
  const langResolution = resolveTurnLanguage(
    {
      transcript: input.text,
      sttLocale: input.sttLocale ?? null,
      primaryLanguage,
      responseLanguage: ctx.responseLanguage ?? 'same-as-input',
    },
    { fallbackNoteShown: conversation.fallbackNoteShown ?? false },
  );
  const language = langResolution.responseLanguage;
  const variant = langResolution.variant;
  if (langResolution.note) conversation.fallbackNoteShown = true;

  // §AH Stream 9 — off-screen wake allowlist. The flag is carried on
  // the turn (set by App from the native `wakeWordDetected` event or a
  // hidden-document web detection); on-screen turns are unaffected.
  const offScreenTurn = input.offScreen === true;
  const allowlist = sanitizeOffscreenAllowlist(ctx.offscreenAllowlist ?? DEFAULT_OFFSCREEN_ALLOWLIST);

  // S3 N5: repeat-answer cache key (deterministic local replies only).
  // Keyed on the exact normalised input + response language + variant +
  // owner name (greetings address the owner) + provider state — the
  // "AI unavailable" reply is only valid while no provider is
  // configured, so an unconfigured turn must never shadow a later
  // configured turn with the same text (and vice versa).
  // §AM Stream S1: the greeting is time-aware (Asia/Karachi day-part),
  // so the key ALSO carries the day-part — a morning "hello" must
  // never be served again at night. (Stop / AI-unavailable replies do
  // not depend on the part; carrying it there is harmless.)
  const hadPendingAtTurnStart = !!conversation.pendingConfirmation;
  const turnCacheKey =
    `${answerCacheKey(stripWakePhrase(input.text, wakePhrase), language, variant)}|owner:${ctx.ownerName ?? ''}|ai:${ctx.aiConfigured ? 'on' : 'off'}|part:${dayPart(now)}`;

  // §AH Stream 9: set by the refusal helpers below; finish() reports it.
  let offscreenRefusedTurn = false;

  const finish = (
    reply: string,
    parsed: ParsedCommand,
    outcome: ActionOutcome | null,
    answerLayer: AnswerLayer | null,
  ): TurnResult => {
    // S3 N5: store deterministic local replies for repeats (greeting /
    // stop only — time/date, weather, calls and confirmations are
    // never cached: their answers change or depend on state).
    // §AH Stream 9: off-screen refusals are never cached — a refusal
    // cached as the greeting reply would be served to a later
    // on-screen "hello".
    if (!offScreenTurn && !hadPendingAtTurnStart && !langResolution.note && (parsed.kind === 'greeting' || parsed.kind === 'stop')) {
      putCachedAnswer(turnCacheKey, { reply, parsed, outcome, answerLayer });
    }
    recordUserTurn(conversation, input.text, { lang: language, source: input.source, parsed });
    recordAssistantTurn(conversation, reply, { lang: language, source: input.source, parsed, action: outcome?.status });
    return {
      reply,
      language,
      variant,
      parsed,
      outcome,
      pendingConfirmation: conversation.pendingConfirmation ?? null,
      fellBack: langResolution.fellBack,
      note: langResolution.note,
      answerLayer,
      offscreenRefused: offscreenRefusedTurn,
    };
  };

  // §AH Stream 9 — off-screen refusal helpers. The enforcement point
  // is this function: every dispatch below passes through here first.
  // refuseOffscreen: a fresh non-allowlisted command — polite refusal
  // + the "shall I open the app?" offer as a pending confirmation
  // (action 'offscreen_open_app'). Nothing ran; no counter consumed.
  // A server-owned pending key ('emergency' | 'offscreen-wake') is
  // never overwritten — the refusal leaves it in place.
  const refuseOffscreen = (parsed: ParsedCommand): TurnResult => {
    offscreenRefusedTurn = true;
    const reply = offscreenRefusalReply(language, variant);
    const serverOwned = conversation.pendingConfirmation
      && (conversation.pendingConfirmation.action === 'emergency'
        || conversation.pendingConfirmation.action === 'offscreen-wake');
    if (!serverOwned) {
      conversation.pendingConfirmation = {
        action: OFFSCREEN_OPEN_APP_ACTION,
        prompt: reply,
        cmd: parsed,
        createdAt: Date.now(),
      };
    }
    return finish(reply, parsed, { status: 'unavailable', message: reply }, 'local-action');
  };
  // refuseOffscreenPending: a yes / answer to a pending flow whose
  // action is not allowlisted off-screen. The original pending is
  // KEPT (the user can still answer it on-screen); nothing runs.
  const refuseOffscreenPending = (parsed: ParsedCommand): TurnResult => {
    offscreenRefusedTurn = true;
    const reply = offscreenPendingRefusalReply(language, variant);
    return finish(reply, parsed, { status: 'unavailable', message: reply }, 'local-action');
  };

  // 0. §Z: a dictated number was awaited — the previous turn asked
  //    the user to say the number ("dial karo" with no digits yet).
  //    The whole turn is the number: valid digits go to the read-back,
  //    a grouped ("three hundred") or short/long dictation is re-asked
  //    with the specific reason, and a turn with NO digits at all that
  //    parses as a fresh command ("stop", weather, a contact call…)
  //    drops the wait and is parsed normally — the user is never
  //    trapped behind the number ask.
  const pendingDialAtTurnStart = pendingDials.get(conversation);
  if (pendingDialAtTurnStart?.stage === 'awaiting_number') {
    const bareNumberText = stripWakePhrase(input.text, wakePhrase);
    const dictated = parseDialledDigits(stripDictationCommandWords(bareNumberText));
    if (dictated.ok) {
      return startDialReadback(dictated.digits, ctx, language, variant, finish);
    }
    if (dictated.reason === 'ambiguous_group') {
      const reply = dialAmbiguousReply(language, variant, ctx.ownerName);
      return finish(reply, { kind: 'dial_number', digits: null }, null, 'local-action');
    }
    if (dictated.reason === 'too_short' || dictated.reason === 'too_long') {
      const reply = dialInvalidReply(language, variant, ctx.ownerName);
      return finish(reply, { kind: 'dial_number', digits: null }, null, 'local-action');
    }
    const freshParsed = parseCommand(input.text, wakePhrase, conversation, now);
    if (freshParsed.kind !== 'unknown' && freshParsed.kind !== 'dial_number') {
      clearPendingDial(conversation);
      // Fall through to the normal handling below (which re-parses it).
    } else {
      const reply = dialAskNumberReply(language, variant, ctx.ownerName);
      return finish(reply, { kind: 'dial_number', digits: null }, null, 'local-action');
    }
  }

  // 0. Stream 3: a dictated number was awaited — the previous turn
  //    asked the user to say the number ("mobile number note karo"
  //    with no digits yet). The whole turn is the number.
  const pendingCall = pendingCalls.get(conversation);
  if (pendingCall?.stage === 'awaiting_number') {
    const bareNumberText = stripWakePhrase(input.text, wakePhrase);
    const dictated = parseDictatedNumber(stripDictationCommandWords(bareNumberText));
    if (dictated.ok) {
      pendingCall.stage = 'awaiting_confirmation';
      pendingCall.number = dictated.digits;
      pendingCall.displayName = dictated.digits;
      pendingCall.dictated = true;
      const prompt = dictatedConfirmPrompt(dictated.digits, language, variant, ctx.ownerName);
      const cmd: ParsedCommand = { kind: 'call_contact', name: dictated.digits };
      const pendingConfirmation: PendingConfirmation = { action: 'call_contact', prompt, cmd, createdAt: Date.now() };
      conversation.pendingConfirmation = pendingConfirmation;
      return finish(prompt, cmd, { status: 'needs_confirmation', message: prompt, prompt, pending: pendingConfirmation }, 'local-action');
    }
    const reply = `${addressPrefix(ctx.ownerName, language, variant)}${pickTable(ASK_NUMBER, language, variant)}`;
    return finish(reply, { kind: 'unknown', raw: input.text }, null, 'local-action');
  }

  // 0b. §X: an ambiguous-contact clarification is awaited — the last
  // turn asked "which one?" with each match's NAME ONLY (§AB). A
  // "no" cancels; a fresh command (weather, stop, a new call, …)
  // drops this state and is parsed normally; a bare clarification
  // (number / exact name / ordinal) picks that contact ONLY and the
  // call flow restarts for them. Anything else re-asks the list —
  // never a guess, never a dial.
  const pendingDisambiguation = pendingDisambiguations.get(conversation);
  if (pendingDisambiguation) {
    const bareDisambiguation = stripWakePhrase(input.text, wakePhrase);
    if (isNo(input.text)) {
      clearPendingDisambiguation(conversation);
      const reply = pickReply(CANCEL_REPLIES, language, variant);
      return finish(reply, { kind: 'call_contact', name: pendingDisambiguation.name }, null, 'local-action');
    }
    // §AB number-on-ask: "number kya hai?" / "number batao" reveals
    // the number(s) — for a named match only that one, otherwise
    // all — and KEEPS the clarification open, so the user can then
    // pick by number. The number is never in the list until asked.
    if (isNumberAsk(input.text)) {
      const named = findMatchNamedInText(bareDisambiguation, pendingDisambiguation.matches);
      const reply = named
        ? numberRevealMessage(named.name, displayPhone(named.phone), language, variant)
        : numbersRevealMessage(pendingDisambiguation.matches, language, variant);
      return finish(reply, { kind: 'call_contact', name: pendingDisambiguation.name }, { status: 'done_locally', message: reply }, 'local-action');
    }
    const freshParsed = parseCommand(input.text, wakePhrase, conversation, now);
    if (freshParsed.kind !== 'unknown' && freshParsed.kind !== 'call_contact') {
      // A fresh command — drop the stale clarification, fall through
      // to the normal handling below (which re-parses it).
      clearPendingDisambiguation(conversation);
    } else {
      const choiceText = freshParsed.kind === 'call_contact' ? freshParsed.name : bareDisambiguation;
      const choice = resolveAmbiguousChoice(choiceText, pendingDisambiguation.matches);
      if (choice) {
        clearPendingDisambiguation(conversation);
        const chosen = pendingDisambiguation.matches.find((c) => c.phone === choice.phone && c.name === choice.name)
          ?? pendingDisambiguation.matches.find((c) => c.phone === choice.phone);
        if (!chosen) {
          // Cannot happen (the choice came from these matches) — but
          // if it ever did, re-ask rather than guess.
          const message = ambiguousContactMessageNamesOnly(pendingDisambiguation.matches, language, variant);
          return finish(message, { kind: 'call_contact', name: pendingDisambiguation.name }, { status: 'invalid', message }, 'local-action');
        }
        return startCallFlowForContact(chosen, undefined, ctx, language, variant, finish);
      }
      if (freshParsed.kind === 'call_contact') {
        // A new call command that does not resolve the ambiguity —
        // drop the stale state and let the normal flow handle it.
        clearPendingDisambiguation(conversation);
      } else {
        // Unresolvable clarification — re-ask with the same list.
        const message = ambiguousContactMessageNamesOnly(pendingDisambiguation.matches, language, variant);
        return finish(message, { kind: 'call_contact', name: pendingDisambiguation.name }, { status: 'invalid', message }, 'local-action');
      }
    }
  }

  // 0c. §AB number-on-ask: a WhatsApp 1:1 ambiguity is awaited —
  // the last turn's handoff came back invalid from the server (an
  // ambiguous name — names only — or not found / limited). A "no"
  // cancels; "number kya hai?" / "number batao" re-asks the server
  // (a 409 costs no credit) and reveals the numbers; a bare number
  // / exact name / ordinal picks that contact and retries the
  // handoff for them only. A fresh command drops this state and is
  // parsed normally; anything else re-asks the names-only list —
  // never a guess, never a handoff.
  const pendingWhatsApp = pendingWhatsAppAmbiguities.get(conversation);
  if (pendingWhatsApp) {
    const bareWhatsApp = stripWakePhrase(input.text, wakePhrase);
    if (isNo(input.text)) {
      clearPendingWhatsAppAmbiguity(conversation);
      const reply = pickReply(CANCEL_REPLIES, language, variant);
      return finish(reply, pendingWhatsApp.cmd, null, 'local-action');
    }
    const freshParsed = parseCommand(input.text, wakePhrase, conversation, now);
    if (freshParsed.kind !== 'unknown' && freshParsed.kind !== 'whatsapp_1to1') {
      // A fresh command — drop the stale ambiguity, fall through to
      // the normal handling below (which re-parses it).
      clearPendingWhatsAppAmbiguity(conversation);
    } else {
      // §AH Stream 9: off-screen, a WhatsApp-ambiguity continuation
      // ("number kya hai?" or a pick) would re-post / retry a handoff
      // — a side effect for a non-allowlisted intent. Refuse and KEEP
      // the ambiguity (answerable on-screen). A fresh command took the
      // branch above and meets the post-parse gate instead; a "no"
      // took the cancel branch (no side effect, still allowed).
      if (offScreenTurn) {
        return refuseOffscreenPending(pendingWhatsApp.cmd);
      }
      const actionCtx: ActionContext = {
        ...createDefaultActionContext({
          conversation,
          language,
          variant,
          diallingDefault: ctx.diallingDefault,
          infoFetch: ctx.infoFetch,
          infoBaseUrl: ctx.infoBaseUrl,
          csrfToken: ctx.csrfToken ?? null,
          locationCountry: ctx.locationCountry ?? null,
          now,
        }),
      };
      // "number kya hai?" — reveal the numbers (re-post: a 409
      // costs no credit). Contacts may have changed since the last
      // turn: a 200 now means the handoff resolves — run it.
      if (isNumberAsk(input.text)) {
        const repost = await postWhatsApp1to1Handoff(pendingWhatsApp.cmd, ctx);
        if (repost === null) {
          const reply = 'Server se rabta nahi ho raha — WhatsApp chat nahi khol saka.';
          return finish(reply, pendingWhatsApp.cmd, { status: 'unavailable', message: reply }, 'local-action');
        }
        if (repost.kind === 'ok') {
          clearPendingWhatsAppAmbiguity(conversation);
          const outcome = await executeCommandAsync(pendingWhatsApp.cmd, actionCtx);
          return finish(outcome.message, pendingWhatsApp.cmd, outcome, 'local-action');
        }
        if (repost.kind === 'ambiguous' && repost.matches.length > 0) {
          const named = findMatchNamedInText(bareWhatsApp, repost.matches);
          const reply = named
            ? numberRevealMessage(named.name, displayPhone(named.phone), language, variant)
            : numbersRevealMessage(repost.matches, language, variant);
          return finish(reply, pendingWhatsApp.cmd, { status: 'done_locally', message: reply }, 'local-action');
        }
        if (repost.kind === 'ambiguous') {
          clearPendingWhatsAppAmbiguity(conversation);
        }
        return finish(repost.message, pendingWhatsApp.cmd, { status: 'unavailable', message: repost.message }, 'local-action');
      }
      // A pick (number / exact name / ordinal) — resolve it against
      // the server's matches, then retry the handoff for that
      // contact only. Unresolvable → re-ask the names-only list.
      const repost = await postWhatsApp1to1Handoff(pendingWhatsApp.cmd, ctx);
      if (repost === null) {
        const reply = 'Server se rabta nahi ho raha — WhatsApp chat nahi khol saka.';
        return finish(reply, pendingWhatsApp.cmd, { status: 'unavailable', message: reply }, 'local-action');
      }
      if (repost.kind === 'ok') {
        clearPendingWhatsAppAmbiguity(conversation);
        const outcome = await executeCommandAsync(pendingWhatsApp.cmd, actionCtx);
        return finish(outcome.message, pendingWhatsApp.cmd, outcome, 'local-action');
      }
      if (repost.kind === 'ambiguous' && repost.matches.length > 0) {
        const choice = resolveAmbiguousChoice(bareWhatsApp, repost.matches);
        if (choice) {
          clearPendingWhatsAppAmbiguity(conversation);
          const retryCmd: Extract<ParsedCommand, { kind: 'whatsapp_1to1' }> = {
            ...pendingWhatsApp.cmd,
            phone: choice.phone,
            name: choice.name,
          };
          const outcome = await executeCommandAsync(retryCmd, actionCtx);
          if (outcome.status === 'invalid') {
            pendingWhatsAppAmbiguities.set(conversation, { cmd: retryCmd });
          }
          return finish(outcome.message, retryCmd, outcome, 'local-action');
        }
        const message = ambiguousContactMessage(repost.matches.map((m) => m.name), language, variant);
        return finish(message, pendingWhatsApp.cmd, { status: 'invalid', message }, 'local-action');
      }
      if (repost.kind === 'ambiguous') {
        clearPendingWhatsAppAmbiguity(conversation);
      }
      return finish(repost.message, pendingWhatsApp.cmd, { status: 'unavailable', message: repost.message }, 'local-action');
    }
  }

  // 1. A pending confirmation is answered first.
  const pending = conversation.pendingConfirmation;
  // MASTER FINAL (Stream 7): a SERVER-owned two-turn key ('emergency'
  // | 'offscreen-wake') is never answered locally — the yes/no answer
  // goes back to the server with the key in the AI context (see the
  // AI branch below). Fall through to normal parsing; 'haan'/'yes'
  // parses as unknown and routes to the AI, which carries the key.
  const serverPending = pending && (pending.action === 'emergency' || pending.action === 'offscreen-wake')
    ? pending
    : null;
  if (pending && !serverPending) {
    // §AH Stream 9: the off-screen "shall I open the app?" offer.
    // A yes opens the app (the offer wakes the screen); a no cancels.
    // Any other turn drops the offer and is parsed normally below.
    // (This branch runs on-screen too — the offer may be answered
    // after the user turns the screen on.)
    if (pending.action === OFFSCREEN_OPEN_APP_ACTION) {
      if (isYes(input.text)) {
        conversation.pendingConfirmation = null;
        let opened = false;
        try {
          opened = (await ctx.openApp?.()) === true;
        } catch {
          opened = false;
        }
        const reply = opened
          ? offscreenAppOpenedReply(language, variant)
          : offscreenAppOpenFailedReply(language, variant);
        return finish(reply, { kind: 'unknown', raw: input.text }, { status: 'done_locally', message: reply }, 'local-action');
      }
      if (isNo(input.text)) {
        conversation.pendingConfirmation = null;
        const reply = pickReply(CANCEL_REPLIES, language, variant);
        return finish(reply, { kind: 'unknown', raw: input.text }, null, 'local-action');
      }
      conversation.pendingConfirmation = null;
    }
    // §Z: a dial read-back is awaited ("sun lein, aap ne ye
    // likhwaya: 0312…"). A yes — "haan", "haan, done, yahi hai",
    // "ab ise call karo", "dial karo" — dials the noted number on the
    // dial pad through the counted §W handoff. A "no" cancels. "Galat
    // hai" / "wrong number" re-takes the number (never dials the one
    // just read back). A fresh dictation without saying no IS a
    // correction: the new digits replace the noted number and are read
    // back. A channel name ("WhatsApp se") does NOT confirm a dial —
    // a dictated number is dial-pad only, so the note keeps the noted
    // number and asks for the yes again. Anything else drops the stale
    // dial state; the generic handling below drops the confirmation
    // and parses the new command.
    const pendingDialNow = pendingDials.get(conversation);
    if (pending.action === 'dial_number' && pendingDialNow?.stage === 'awaiting_confirmation') {
      const bareAnswer = stripWakePhrase(input.text, wakePhrase);
      const channelAnswer = parseChannel(input.text);
      const dialCall: PendingCall = {
        stage: 'awaiting_confirmation',
        displayName: pendingDialNow.contactName ?? pendingDialNow.number,
        number: pendingDialNow.number,
        dictated: true,
      };
      // §AH Stream 9: completing the dial off-screen needs
      // 'dial_number' in the allowlist (it is, by default). Without
      // it, refuse and KEEP the read-back pending (answerable
      // on-screen). A re-take / "wrong number" / cancel below has no
      // dial side effect and stays allowed.
      const dialCompletes = channelAnswer === 'dialpad' || channelAnswer === 'tel'
        || isYes(input.text) || isDialReadbackYes(bareAnswer);
      if (dialCompletes && offScreenTurn && !isOffscreenAllowed('dial_number', allowlist)) {
        return refuseOffscreenPending(pending.cmd);
      }
      if (channelAnswer === 'dialpad' || channelAnswer === 'tel') {
        conversation.pendingConfirmation = null;
        clearPendingDial(conversation);
        return await completeCallHandoff(dialCall, 'dialpad', ctx, language, variant, finish);
      }
      if (channelAnswer) {
        const reply = dialChannelNoteReply(language, variant);
        pending.prompt = reply;
        return finish(reply, pending.cmd, { status: 'needs_confirmation', message: reply, prompt: reply, pending }, 'local-action');
      }
      if (isYes(input.text) || isDialReadbackYes(bareAnswer)) {
        conversation.pendingConfirmation = null;
        clearPendingDial(conversation);
        return await completeCallHandoff(dialCall, 'dialpad', ctx, language, variant, finish);
      }
      if (isDialWrongNumber(bareAnswer)) {
        conversation.pendingConfirmation = null;
        pendingDials.set(conversation, { stage: 'awaiting_number', number: '', contactName: null });
        const reply = dialWrongNumberReply(language, variant, ctx.ownerName);
        return finish(reply, pending.cmd, null, 'local-action');
      }
      if (isNo(input.text)) {
        conversation.pendingConfirmation = null;
        clearPendingDial(conversation);
        try {
          ctx.logCall?.({ contactName: pendingDialNow.contactName ?? pendingDialNow.number, number: pendingDialNow.number, channel: 'dialpad', outcome: 'cancelled' });
        } catch {
          /* call logging never breaks the turn */
        }
        const reply = pickReply(CANCEL_REPLIES, language, variant);
        return finish(reply, pending.cmd, null, 'local-action');
      }
      const redictated = parseDialledDigits(stripDictationCommandWords(bareAnswer));
      if (redictated.ok) {
        return startDialReadback(redictated.digits, ctx, language, variant, finish);
      }
      if (redictated.reason === 'ambiguous_group') {
        const reply = dialAmbiguousReply(language, variant, ctx.ownerName);
        return finish(reply, pending.cmd, { status: 'needs_confirmation', message: reply, prompt: reply, pending }, 'local-action');
      }
      // Anything else: drop the stale dial state; the generic
      // handling below drops the confirmation and parses the new command.
      clearPendingDial(conversation);
    }
    // Stream 3: a call confirmation this turn processor started. A
    // channel name IS the confirmation ("WhatsApp" = yes, on
    // WhatsApp); a bare yes confirms with the preset channel or the
    // dial-pad default; a no cancels (and is logged as cancelled).
    if (pending.action === 'call_contact' && pendingCall?.stage === 'awaiting_confirmation') {
      // §AB number-on-ask: "number kya hai?" / "number batao" reveals
      // this contact's number and KEEPS the confirmation open — the
      // user can still say yes / no / a channel afterwards. (For a
      // dictated number the digits are already in the prompt, so the
      // reveal just repeats them.)
      if (isNumberAsk(input.text)) {
        const reply = numberRevealMessage(pendingCall.displayName, displayPhone(pendingCall.number), language, variant);
        return finish(reply, pending.cmd, { status: 'needs_confirmation', message: reply, prompt: pending.prompt, pending }, 'local-action');
      }
      const channelAnswer = parseChannel(input.text);
      // §AH Stream 9: completing the call off-screen needs
      // 'call_contact' in the allowlist (NOT in the default — the
      // admin adds it). Without it, refuse and KEEP the confirmation
      // pending (answerable on-screen). The number reveal / cancel
      // below have no dial side effect and stay allowed.
      const callCompletes = Boolean(channelAnswer) || isYes(input.text);
      if (callCompletes && offScreenTurn && !isOffscreenAllowed('call_contact', allowlist)) {
        return refuseOffscreenPending(pending.cmd);
      }
      if (channelAnswer) {
        conversation.pendingConfirmation = null;
        clearPendingCall(conversation);
        return await completeCallHandoff(pendingCall, channelAnswer, ctx, language, variant, finish);
      }
      if (isYes(input.text)) {
        conversation.pendingConfirmation = null;
        clearPendingCall(conversation);
        return await completeCallHandoff(pendingCall, pendingCall.channel ?? 'dialpad', ctx, language, variant, finish);
      }
      if (isNo(input.text)) {
        conversation.pendingConfirmation = null;
        clearPendingCall(conversation);
        try {
          ctx.logCall?.({ contactName: pendingCall.displayName, number: pendingCall.number, channel: pendingCall.channel ?? 'dialpad', outcome: 'cancelled' });
        } catch {
          /* call logging never breaks the turn */
        }
        const reply = pickReply(CANCEL_REPLIES, language, variant);
        return finish(reply, pending.cmd, null, 'local-action');
      }
      // Anything else: drop the stale call state; the normal handling
      // below drops the confirmation and parses the new command.
      clearPendingCall(conversation);
    }
    // §AH Stream 9: a yes to any other pending action off-screen
    // would execute a non-allowlisted intent — refuse and KEEP the
    // pending (answerable on-screen). (Dial / call pendings returned
    // above; the open-app offer returned above. A "no" still cancels
    // below — cancelling has no side effect.)
    if (offScreenTurn && isYes(input.text)) {
      return refuseOffscreenPending(pending.cmd);
    }
    if (isYes(input.text)) {
      conversation.pendingConfirmation = null;
      const actionCtx: ActionContext = {
        ...createDefaultActionContext({
          conversation,
          language,
          variant,
          diallingDefault: ctx.diallingDefault,
          confirmation: pending,
          locationCountry: ctx.locationCountry ?? null,
          now,
        }),
      };
      const outcome = executeCommand(pending.cmd, actionCtx);
      // §Z: a dial_number confirmation never reaches this generic
      // branch (the dial read-back branch above answers it first) —
      // the narrowing here is only so a stale dial confirmation
      // still gets a sensible reply instead of a type error.
      const reply = outcome.status === 'done_locally' || outcome.status === 'saved_locally'
        ? outcome.message
        : pending.cmd.kind === 'dial_number'
          ? (pending.cmd.digits
            ? dialReadbackReply(pending.cmd.digits, null, language, variant)
            : dialAskNumberReply(language, variant))
          : describeReply(pending.cmd, language, { variant });
      return finish(reply, pending.cmd, outcome, 'local-action');
    }
    if (isNo(input.text)) {
      conversation.pendingConfirmation = null;
      const reply = pickReply(CANCEL_REPLIES, language, variant);
      return finish(reply, pending.cmd, null, 'local-action');
    }
    // Anything else: the user moved on — drop the stale confirmation
    // and parse the new command normally.
    conversation.pendingConfirmation = null;
  }

  // 1b. Stream 3: voice shortcuts BEFORE the generic parser — an
  // exact/near phrase match returns the stored response verbatim.
  const bare = stripWakePhrase(input.text, wakePhrase);
  // §AH Stream 9: shortcuts are canned replies for arbitrary intents —
  // off-screen they are skipped, so the turn meets the post-parse
  // gate below instead of answering an unlisted intent.
  const shortcut = offScreenTurn ? null : matchShortcut(ctx.shortcuts, bare);
  if (shortcut) {
    return finish(
      shortcut.response,
      { kind: 'unknown', raw: input.text },
      { status: 'done_locally', message: shortcut.response },
      'local-action',
    );
  }

  // 1c. Stream 3: end-call / pickup are native (APK) capabilities —
  // on the web they reply honestly instead of pretending to work.
  // (§AB, 19 Nov 2026: a phrase the dialer matcher claims —
  // "call utha lo" / "call kaat do" / "call band karo" — is NOT
  // answered here; it falls through to the parser so the
  // dialer_control action answers it — on the web with the honest
  // unavailable note, in the APK by actually answering / ending
  // the call. Only phrases the matcher does NOT claim keep the
  // hardcoded web reply below.)
  if (isEndCallRequest(bare) && !parseDialerIntent(bare)) {
    const reply = pickTable(END_CALL_WEB, language, variant);
    return finish(reply, { kind: 'unknown', raw: input.text }, { status: 'done_locally', message: reply }, 'local-action');
  }
  if (isAnswerCallRequest(bare) && !parseDialerIntent(bare)) {
    const reply = pickTable(ANSWER_CALL_WEB, language, variant);
    return finish(reply, { kind: 'unknown', raw: input.text }, { status: 'done_locally', message: reply }, 'local-action');
  }

  // 1d. Stream 3: dictated number ("mobile number note karo ...") —
  // parse + validate the digits, then confirm before any handoff.
  // No digits yet: ask for the number and await it next turn.
  if (looksLikeDictatedNumberCommand(bare)) {
    // §AH Stream 9: starting the dial flow off-screen needs
    // 'dial_number' in the allowlist (it is, by default).
    if (offScreenTurn && !isOffscreenAllowed('dial_number', allowlist)) {
      return refuseOffscreen({ kind: 'dial_number', digits: null });
    }
    const stripped = stripDictationCommandWords(bare);
    const dictated = parseDictatedNumber(stripped);
    if (dictated.ok) {
      const call: PendingCall = { stage: 'awaiting_confirmation', displayName: dictated.digits, number: dictated.digits, dictated: true };
      pendingCalls.set(conversation, call);
      const prompt = dictatedConfirmPrompt(dictated.digits, language, variant, ctx.ownerName);
      const cmd: ParsedCommand = { kind: 'call_contact', name: dictated.digits };
      const pendingConfirmation: PendingConfirmation = { action: 'call_contact', prompt, cmd, createdAt: Date.now() };
      conversation.pendingConfirmation = pendingConfirmation;
      return finish(prompt, cmd, { status: 'needs_confirmation', message: prompt, prompt, pending: pendingConfirmation }, 'local-action');
    }
    pendingCalls.set(conversation, { stage: 'awaiting_number', displayName: '', number: '' });
    const reply = `${addressPrefix(ctx.ownerName, language, variant)}${pickTable(ASK_NUMBER, language, variant)}`;
    return finish(reply, { kind: 'unknown', raw: input.text }, null, 'local-action');
  }

  // 1e. Stream 3: a call that already names its channel.
  const channelCall = parseChannelCallCommand(bare, wakePhrase, conversation, now);
  if (channelCall) {
    // §AH Stream 9: starting a named-contact call off-screen needs
    // 'call_contact' in the allowlist (NOT in the default).
    if (offScreenTurn && !isOffscreenAllowed('call_contact', allowlist)) {
      return refuseOffscreen({ kind: 'call_contact', name: channelCall.name });
    }
    return startCallFlow(channelCall.name, channelCall.channel, ctx, language, variant, finish);
  }

  // S3 N5: repeat-answer cache — an exact repeat of a deterministic
  // local turn (greeting / stop / AI-unavailable) returns the stored
  // reply without re-parsing or re-executing. The turn is still
  // recorded via finish(), and pending confirmations, shortcuts,
  // call flows and fallback notes all bypass the cache (checked above
  // / guarded by hadPendingAtTurnStart + note).
  // §AH Stream 9: off-screen turns NEVER read the cache — a cached
  // greeting / stop / AI-unavailable reply would bypass the gate.
  if (!offScreenTurn && !hadPendingAtTurnStart && !langResolution.note) {
    const cached = getCachedAnswer(turnCacheKey);
    if (cached) return finish(cached.reply, cached.parsed, cached.outcome, cached.answerLayer);
  }

  // 2. Local parse first, with context (follow-ups + slot carry-over).
  const parsed = parseCommand(input.text, wakePhrase, conversation, now);

  // §AH Stream 9 — THE GATE (post-parse, pre-dispatch): on an
  // off-screen turn, only allowlisted intents may execute. Everything
  // else — including `unknown` (which would otherwise route to AI or a
  // custom command) — is refused with no side effect, before the local
  // registry (step 4), the call / dial flows, or the AI route (step 5).
  if (offScreenTurn && !isOffscreenAllowed(parsed.kind, allowlist)) {
    return refuseOffscreen(parsed);
  }

  // 3a. §AM Stream S1 (HUMANIZE): warm small-talk intents — love /
  // miss / how-are-you / friend / joke / good morning / good night.
  // The parser owns no small-talk kinds, so these arrive as
  // `unknown` and are matched here, BEFORE custom commands and the
  // AI route (a friend's "I love you" must never reach a provider).
  // This also runs BEFORE the follow-up clarification below: the
  // follow-up heuristic claims any turn starting with "main" /
  // "mein" ("main aap se mohabbat karta hoon" is a love note, not a
  // place follow-up), while the humanize matcher is anchored to
  // exact small-talk phrases, so it never claims a real follow-up.
  // On-screen only: the off-screen gate above already refused
  // non-allowlisted turns, and these kinds are not allowlisted —
  // exactly like `greeting`.
  if (parsed.kind === 'unknown') {
    const humanizeKind = matchHumanizeIntent(bare);
    if (humanizeKind) {
      const reply = humanizeReply(humanizeKind, {
        language,
        variant,
        ownerName: ctx.ownerName,
        mood: detectMood(bare),
        now,
        conversation,
      });
      return finish(reply, parsed, { status: 'done_locally', message: reply }, 'local-action');
    }
  }

  // 3. Unresolved follow-up ⇒ clarification, never a guess.
  if (parsed.kind === 'unknown' && looksLikeFollowUp(input.text)) {
    const reply = pickReply(CLARIFY_PLACE_REPLIES, language, variant);
    return finish(reply, parsed, null, 'local-action');
  }

  // 4. Local action via the registry (never AI for local intents).
  // Async path: the info actions (weather/prayer/fuel) fetch the local
  // chat server, so they return a Promise; sync actions still work
  // through executeCommandAsync unchanged.
  if (parsed.kind !== 'unknown') {
    // Stream 3: the call flow (confirmation + channel question) lives
    // in this file, not the registry action — the registry action
    // stays for direct callers and never asks the channel question.
    if (parsed.kind === 'call_contact') {
      return startCallFlow(parsed.name, undefined, ctx, language, variant, finish);
    }
    // §Z: the dictated-number dial flow (read-back IS the
    // confirmation; the counted handoff happens on the yes).
    if (parsed.kind === 'dial_number') {
      return await startDialFlow(parsed, input.text, wakePhrase, ctx, language, variant, finish);
    }
    // Stream 3: a stop also drops any pending call state.
    if (parsed.kind === 'stop') {
      clearPendingCall(conversation);
      clearPendingDial(conversation);
      clearPendingDisambiguation(conversation);
      clearPendingWhatsAppAmbiguity(conversation);
    }
    const actionCtx: ActionContext = {
      ...createDefaultActionContext({
        conversation,
        language,
        variant,
        diallingDefault: ctx.diallingDefault,
        infoFetch: ctx.infoFetch,
        infoBaseUrl: ctx.infoBaseUrl,
        csrfToken: ctx.csrfToken ?? null,
        locationCountry: ctx.locationCountry ?? null,
        now,
      }),
    };
    const outcome = await executeCommandAsync(parsed, actionCtx);
    // §AB number-on-ask: an invalid WhatsApp 1:1 answer (ambiguous
    // on the server — names only — or not found / limited) keeps the
    // request so a follow-up "number kya hai?" can reveal the
    // numbers and a number/name pick can retry it — never a guess.
    // Any other whatsapp outcome clears the remembered request.
    if (parsed.kind === 'whatsapp_1to1' && outcome.status === 'invalid') {
      pendingWhatsAppAmbiguities.set(conversation, { cmd: parsed });
    } else if (parsed.kind === 'whatsapp_1to1') {
      clearPendingWhatsAppAmbiguity(conversation);
    }
    if (outcome.status === 'needs_confirmation') {
      conversation.pendingConfirmation = outcome.pending;
      return finish(outcome.prompt, parsed, outcome, 'local-action');
    }
    let reply: string;
    if (outcome.status === 'done_locally' && (parsed.kind === 'get_time' || parsed.kind === 'get_date')) {
      // Speak the exact device value the action computed.
      reply = describeReply(
        parsed.kind === 'get_time'
          ? { kind: 'get_time', timeText: outcome.value }
          : { kind: 'get_date', dateText: outcome.value },
        language,
        { variant },
      );
    } else if (outcome.status === 'done_locally' && parsed.kind === 'add_contact') {
      // (call_contact never reaches here — step 4 routes it through
      // startCallFlow above, which asks the channel question.)
      reply = outcome.message;
    } else if (outcome.status === 'invalid' && parsed.kind === 'add_contact') {
      reply = outcome.message;
    } else if (
      (outcome.status === 'done_locally' || outcome.status === 'unavailable')
      && (parsed.kind === 'get_weather' || parsed.kind === 'get_prayer_times' || parsed.kind === 'get_fuel_price'
        || parsed.kind === 'get_dollar_price' || parsed.kind === 'open_app')
    ) {
      // Stream 7: the live info answer (or its honest unavailable
      // message) IS the reply — describeReply() still carries the old
      // "not connected" text for these intents and must not override it.
      // §AL Stream 2: get_dollar_price / open_app join the same rule —
      // the ACTION built the real answer (live rate / opened-where),
      // and the generic template is only an acknowledgement.
      reply = outcome.message;
    } else if (outcome.status === 'done_remote') {
      // Stream 8: a TXS call that actually succeeded — the formatted
      // TXS result IS the reply. describeReply() still carries the old
      // "not connected" text for these intents and must not override it.
      // (The live TXS result is English-only for now; localising it is
      // future work — the outcome message is recorded either way.)
      reply = outcome.message;
    } else if (
      (outcome.status === 'not_connected' || outcome.status === 'unavailable')
      && parsed.kind === 'get_txs_overview'
    ) {
      // §AB (coordinator, 19 Nov 2026): the action built the honest
      // answer ("TXS sign-in is needed…" / "TXS answered, but…") —
      // describeReply() has no get_txs_overview template and would
      // fall back to a generic "unknown" reply, throwing the real
      // answer away.
      reply = outcome.message;
    } else if (
      (outcome.status === 'done_locally' || outcome.status === 'invalid' || outcome.status === 'unavailable')
      && (parsed.kind === 'whatsapp_1to1' || (DIALER_CONTROL_KINDS as readonly string[]).includes(parsed.kind))
    ) {
      // §AB (19 Nov 2026): the ACTION built the real answer — the
      // caller name / missed-calls list for the dialer questions,
      // the WhatsApp instruction for a handoff, the honest error
      // for a 404 / 409 / 429 / refusal. The generic template is
      // only an acknowledgement ("Understood: who is calling") and
      // would throw the real answer away.
      reply = outcome.message;
    } else if (
      (outcome.status === 'done_locally' || outcome.status === 'invalid' || outcome.status === 'unavailable')
      && isToolCommandKind(parsed.kind)
    ) {
      // §AG (20 Nov 2026): the tool ACTION built the real answer — the
      // BMI result, the generated password, the to-do list, the honest
      // "I need the numbers" prompt. describeReply() only carries a
      // generic acknowledgement for these kinds and would throw the
      // real answer away.
      reply = outcome.message;
    } else if (parsed.kind === 'greeting') {
      // §AM Stream S1: time-aware, varied, warm greeting — the saved
      // name is addressed by the §E6 prefix below, exactly as before.
      // The generic describeReply greeting template stays as the
      // fallback and is never spoken on this path. When the user
      // NAMED the part of day ("good morning" said at night — the
      // parser claims those phrases as `greeting`), their words win
      // over the clock; otherwise the clock's day-part does.
      const saidPart = matchHumanizeIntent(bare);
      const forcePart =
        saidPart === 'good_morning' ? 'morning'
        : saidPart === 'good_afternoon' ? 'afternoon'
        : saidPart === 'good_evening' ? 'evening'
        : saidPart === 'good_night' ? 'night'
        : undefined;
      reply = humanizedGreetingReply({ language, variant, now, forcePart, conversation });
    } else {
      reply = describeReply(parsed, language, { variant });
    }
    if (langResolution.note) reply = `${langResolution.note} ${reply}`;
    // Stream 3 (§E6): address the owner by name on greetings.
    if (parsed.kind === 'greeting' && ctx.ownerName) {
      reply = `${addressPrefix(ctx.ownerName, language, variant)}${reply}`;
    }
    return finish(reply, parsed, outcome, 'local-action');
  }

  // 5. Unknown: AI only when configured, else the honest unavailable reply.
  // Admin custom commands (§AC-B) run BEFORE the AI fallback: an
  // admin-defined canned reply is a deliberate override, but only
  // for `unknown` commands — a parsed local action (step 4) always
  // wins over a custom command.
  const customMatch = ctx.customCommands?.length
    ? matchCustomCommand(input.text, ctx.customCommands)
    : null;
  if (customMatch) {
    return finish(customMatch.reply, parsed, { status: 'done_locally', message: customMatch.reply }, 'custom-command');
  }
  const decision = routeTurn(parsed, { configured: ctx.aiConfigured ?? false });
  if (decision === 'ai' && ctx.ai) {
    const aiContext = {
      turns: conversation.turns.map((t) => ({ role: t.role, text: t.text, at: t.at })),
      lastIntent: conversation.lastIntent?.kind ?? null,
      pendingConfirmation: conversation.pendingConfirmation
        ? { action: conversation.pendingConfirmation.action, prompt: conversation.pendingConfirmation.prompt }
        : null,
    };
    const response = await ctx.ai.chat(buildAiRequest(input.text, language, aiContext));
    // The client's failure `message` IS the user-facing text (the HTTP
    // client carries the server's exact wording — e.g. the policy gate's
    // Urdu block message, which must be displayed verbatim per design
    // §4.3). Fall back to the generic wording only when the client gives
    // no message. The stub clients' messages are the same strings
    // aiFailureUserMessage() produces, so their behaviour is unchanged.
    // A successful AI reply is 'ai_answered' — NOT 'unavailable' (the
    // App diagnostics stage must not label a real answer as
    // "provider unconfigured").
    if (response.ok) {
      // MASTER FINAL (Stream 7): store / clear the server's two-turn
      // pending key. A key in the reply means the server is still
      // waiting (it re-asked the question); no key means the flow
      // finished and the stored key is dropped.
      if (response.pendingConfirmation === 'emergency' || response.pendingConfirmation === 'offscreen-wake') {
        conversation.pendingConfirmation = {
          action: response.pendingConfirmation,
          prompt: response.text,
          cmd: { kind: 'unknown', raw: input.text },
          createdAt: Date.now(),
        };
      } else if (serverPending) {
        conversation.pendingConfirmation = null;
      }
      // The server's layer label travels on the response (kb /
      // local-model / api); absent only on a pre-layer server, where
      // the provider path means 'api'.
      return finish(response.text, parsed, { status: 'ai_answered', message: response.text }, response.answerLayer ?? 'api');
    }
    const reply = response.message || aiFailureUserMessage(response.error, { isAdmin: ctx.isAdmin ?? false, lang: language });
    return finish(reply, parsed, { status: 'unavailable', message: reply }, null);
  }
  const reply = aiUnavailableReply(language);
  // S3 N5: the honest unavailable reply is deterministic — cache it
  // for exact repeats (same guards as the lookup above).
  if (!hadPendingAtTurnStart && !langResolution.note) {
    putCachedAnswer(turnCacheKey, { reply, parsed, outcome: { status: 'unavailable', message: reply }, answerLayer: null });
  }
  return finish(reply, parsed, { status: 'unavailable', message: reply }, null);
}
