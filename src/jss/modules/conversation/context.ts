// @ts-nocheck
/**
 * Conversation context — multi-turn memory for the voice assistant
 * (ULTIMATE MASTER §5.5, Stream S4).
 *
 * - Turns are capped at {@link MAX_CONVERSATION_TURNS} (20, Decisions Q12);
 *   the oldest turn is dropped when the cap is hit. The cap is a named
 *   constant and is stated in the diagnostics export.
 * - Slot carry-over: `lastIntent` (the full previous parsed command),
 *   `lastPlace` and `lastFuel` let the parser resolve follow-ups
 *   ("and in Karachi?") — ONLY when the new utterance has no explicit
 *   slot. The parser NEVER invents a slot: an unresolved follow-up
 *   returns `unknown` and the turn processor asks a clarifying
 *   question instead of guessing.
 * - Persistence is IN-MEMORY ONLY by default. The context is written to
 *   `conversation.v1` ONLY when the user opts in (Decisions Q12).
 *   "Clear conversation" clears memory AND storage.
 *
 * This module is pure storage + slot bookkeeping. It never parses, never
 * speaks, never calls a network. `Turn.lang` is the response language
 * resolved for that turn (S6 detect.ts); `Turn.source` records how the
 * turn started (tap / wake / barge-in / continuous).
 */
import type { ParsedCommand } from '../command-engine/parser';
import type { LanguageId } from '../language/registry';

/** Maximum turns kept in memory (Decisions Q12). Oldest dropped first. */
export const MAX_CONVERSATION_TURNS = 20;

/** Storage key for the opt-in persisted conversation (design §4.2). */
export const CONVERSATION_STORAGE_KEY = 'ali-ai-voice-agent.conversation.v1';

/**
 * Opt-in flag key. Persisting the conversation needs a flag of its own:
 * the context key itself only exists while the user is opted in, so the
 * choice has to live somewhere that survives "Clear conversation".
 * Value is the literal string '1' when opted in; the key is absent
 * otherwise. (One extra key beyond design §4.2, required by Q12.)
 */
export const CONVERSATION_PERSIST_OPT_IN_KEY =
  'ali-ai-voice-agent.conversation.v1.opt-in';

export const CONVERSATION_VERSION = 1;

export type TurnSource = 'tap' | 'wake' | 'barge-in' | 'continuous';

export interface Turn {
  id: string;
  at: number;
  role: 'user' | 'assistant';
  text: string;
  lang: LanguageId;
  intent?: ParsedCommand['kind'];
  action?: string;
  source: TurnSource;
}

/** A confirmation the assistant is waiting on (design §8.3). The next
 *  yes/no turn is parsed as a follow-up against this, not as a new
 *  command. */
export interface PendingConfirmation {
  action: string;
  prompt: string;
  cmd: ParsedCommand;
  createdAt: number;
}

export interface ConversationContext {
  turns: Turn[];
  /** The full previous parsed command (not just its kind) — follow-up
   *  resolution reads its slots (place / fuel / title / whenText). */
  lastIntent?: ParsedCommand | null;
  lastPlace?: string | null;
  lastFuel?: 'petrol' | 'diesel' | null;
  startedAt: number;
  lastActiveAt: number;
  pendingConfirmation?: PendingConfirmation | null;
  /** True once the one-time "replying in English" fallback note has
   *  been shown in this conversation (S6 response-language policy). */
  fallbackNoteShown?: boolean;
}

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createConversationContext(now: number = Date.now()): ConversationContext {
  return {
    turns: [],
    lastIntent: null,
    lastPlace: null,
    lastFuel: null,
    startedAt: now,
    lastActiveAt: now,
    pendingConfirmation: null,
    fallbackNoteShown: false,
  };
}

/**
 * Update the carry-over slots from a parsed command. Called when a turn
 * is recorded with its parsed command. Slots are only ever copied from
 * a command the user actually said — never invented.
 */
export function updateSlotsFromCommand(ctx: ConversationContext, cmd: ParsedCommand): void {
  // WAIT never overwrites the carry-over slots: pausing a turn must not
  // erase the previous command ("weather in Lahore" → "wait" → "and in
  // Karachi?" still resolves to weather in Karachi). The session — and
  // its slots — stay exactly as they were.
  if (cmd.kind === 'wait') return;
  ctx.lastIntent = cmd;
  if (cmd.kind === 'get_weather' || cmd.kind === 'get_prayer_times') {
    if (cmd.place) ctx.lastPlace = cmd.place;
  }
  if (cmd.kind === 'get_fuel_price') {
    if (cmd.fuel) ctx.lastFuel = cmd.fuel;
  }
}

/**
 * Append a turn, enforcing the 20-turn cap (oldest dropped first) and
 * refreshing `lastActiveAt`. When `parsed` is supplied the carry-over
 * slots are updated from it.
 */
export function addTurn(
  ctx: ConversationContext,
  turn: Omit<Turn, 'id' | 'at'> & { id?: string; at?: number },
  parsed?: ParsedCommand,
): Turn {
  const full: Turn = {
    id: turn.id ?? newId(),
    at: turn.at ?? Date.now(),
    ...turn,
  };
  ctx.turns.push(full);
  if (ctx.turns.length > MAX_CONVERSATION_TURNS) {
    ctx.turns.splice(0, ctx.turns.length - MAX_CONVERSATION_TURNS);
  }
  ctx.lastActiveAt = full.at;
  if (parsed) updateSlotsFromCommand(ctx, parsed);
  return full;
}

export function recordUserTurn(
  ctx: ConversationContext,
  text: string,
  opts: { lang: LanguageId; source: TurnSource; parsed?: ParsedCommand; at?: number },
): Turn {
  return addTurn(
    ctx,
    { role: 'user', text, lang: opts.lang, source: opts.source, intent: opts.parsed?.kind, at: opts.at },
    opts.parsed,
  );
}

export function recordAssistantTurn(
  ctx: ConversationContext,
  text: string,
  opts: { lang: LanguageId; source: TurnSource; parsed?: ParsedCommand; action?: string; at?: number },
): Turn {
  return addTurn(
    ctx,
    { role: 'assistant', text, lang: opts.lang, source: opts.source, intent: opts.parsed?.kind, action: opts.action, at: opts.at },
    undefined, // assistant turns never overwrite the user's carry-over slots
  );
}

/** Remove every turn and reset the carry-over slots + pending confirmation. */
export function clearConversation(ctx: ConversationContext): void {
  ctx.turns = [];
  ctx.lastIntent = null;
  ctx.lastPlace = null;
  ctx.lastFuel = null;
  ctx.pendingConfirmation = null;
  ctx.fallbackNoteShown = false;
  ctx.lastActiveAt = Date.now();
  clearPersistedConversation();
}

export function conversationTurnCount(ctx: ConversationContext): number {
  return ctx.turns.length;
}

/* ------------------------------------------------------------------ */
/* Opt-in persistence (Decisions Q12).                                 */
/* ------------------------------------------------------------------ */

export function isConversationPersistenceOptIn(): boolean {
  try {
    return localStorage.getItem(CONVERSATION_PERSIST_OPT_IN_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Opt the user in or out of conversation persistence. Opting OUT deletes
 * any stored conversation immediately. Opting in does not write anything
 * until the next `saveConversation` call.
 */
export function setConversationPersistenceOptIn(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(CONVERSATION_PERSIST_OPT_IN_KEY, '1');
    } else {
      localStorage.removeItem(CONVERSATION_PERSIST_OPT_IN_KEY);
      localStorage.removeItem(CONVERSATION_STORAGE_KEY);
    }
  } catch {
    /* storage unavailable — persistence stays in-memory only */
  }
}

interface StoredConversation {
  v: number;
  turns: Turn[];
  lastIntent?: ParsedCommand | null;
  lastPlace?: string | null;
  lastFuel?: 'petrol' | 'diesel' | null;
  startedAt: number;
  lastActiveAt: number;
}

/** Persist the context — a no-op unless the user opted in. */
export function saveConversation(ctx: ConversationContext): boolean {
  if (!isConversationPersistenceOptIn()) return false;
  const stored: StoredConversation = {
    v: CONVERSATION_VERSION,
    turns: ctx.turns.slice(-MAX_CONVERSATION_TURNS),
    lastIntent: ctx.lastIntent ?? null,
    lastPlace: ctx.lastPlace ?? null,
    lastFuel: ctx.lastFuel ?? null,
    startedAt: ctx.startedAt,
    lastActiveAt: ctx.lastActiveAt,
  };
  try {
    localStorage.setItem(CONVERSATION_STORAGE_KEY, JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

/** Load the persisted context, or a fresh one when nothing is stored
 *  (or the stored value is corrupt / a newer version — corrupt data is
 *  never trusted, and the bad value is dropped, not migrated). */
export function loadConversation(): ConversationContext {
  const fresh = createConversationContext();
  if (!isConversationPersistenceOptIn()) return fresh;
  try {
    const raw = localStorage.getItem(CONVERSATION_STORAGE_KEY);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw) as Partial<StoredConversation>;
    if (typeof parsed !== 'object' || parsed === null || parsed.v !== CONVERSATION_VERSION) return fresh;
    if (!Array.isArray(parsed.turns)) return fresh;
    const turns = parsed.turns.filter(
      (t): t is Turn =>
        typeof t === 'object' && t !== null &&
        typeof t.id === 'string' && typeof t.text === 'string' &&
        (t.role === 'user' || t.role === 'assistant'),
    ).slice(-MAX_CONVERSATION_TURNS);
    return {
      turns,
      lastIntent: parsed.lastIntent ?? null,
      lastPlace: parsed.lastPlace ?? null,
      lastFuel: parsed.lastFuel ?? null,
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : fresh.startedAt,
      lastActiveAt: typeof parsed.lastActiveAt === 'number' ? parsed.lastActiveAt : fresh.lastActiveAt,
      pendingConfirmation: null, // a pending confirmation never survives a reload
      fallbackNoteShown: false,
    };
  } catch {
    return fresh;
  }
}

/** Delete the stored conversation (memory is the caller's job — see
 *  `clearConversation`, which does both). */
export function clearPersistedConversation(): void {
  try {
    localStorage.removeItem(CONVERSATION_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
