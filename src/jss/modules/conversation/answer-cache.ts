// @ts-nocheck
/**
 * S3 — N5 Fast answers: in-session repeat-answer cache.
 *
 * Finding (verified in src/modules/conversation/turn.ts): local
 * intents NEVER wait on a provider probe — the parser runs first and
 * only an `unknown` turn routes to AI. So there is no serial provider
 * wait to remove from the local path. What this cache removes is the
 * re-parse + re-execute cost for the small set of DETERMINISTIC
 * local replies: greetings, stop replies, and the honest
 * "AI unavailable" reply. Time/date, weather, fuel, prayer, calls,
 * confirmations and anything with a slot are NEVER cached (their
 * answers change or depend on state).
 *
 * Measured effect is sub-millisecond per repeat (parsing is already
 * fast) — the cache is a correctness-preserving micro-optimisation,
 * not a user-visible speedup, and the manifest reports it honestly.
 * Entries live only for the session (a module-level Map, never
 * persisted) and are keyed by normalised text + language + variant.
 */
import type { ParsedCommand } from '../command-engine/parser';
import type { ActionOutcome } from '../actions/types';
import type { AnswerLayer } from '../ai/answer-layers';

export interface CachedAnswer {
  reply: string;
  parsed: ParsedCommand;
  outcome: ActionOutcome | null;
  answerLayer: AnswerLayer | null;
}

const cache = new Map<string, CachedAnswer>();

export function answerCacheKey(normalisedText: string, language: string, variant: string): string {
  return `${language}|${variant}|${normalisedText.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/** Only these deterministic kinds may be cached. */
export function isCacheableKind(kind: string): boolean {
  return kind === 'greeting' || kind === 'stop' || kind === 'ai-unavailable';
}

export function getCachedAnswer(key: string): CachedAnswer | null {
  return cache.get(key) ?? null;
}

export function putCachedAnswer(key: string, answer: CachedAnswer): void {
  if (cache.size > 200) cache.clear();
  cache.set(key, answer);
}

export function clearAnswerCache(): void {
  cache.clear();
}

export function answerCacheSize(): number {
  return cache.size;
}
