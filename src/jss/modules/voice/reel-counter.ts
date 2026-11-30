// @ts-nocheck
/**
 * S3 — N4 Reel-scrolling counter.
 * "Hey Ali, I am going to scroll reels, count them" → start a session
 * (voice or tap); each reel is logged by tapping +1 (or a voice
 * "next reel") with an optional topic tag. Shows total reels,
 * per-topic counts, time spent, and percentages.
 *
 * HONEST LABEL (shown in UI): "Counts reels you log in this app — it
 * cannot see other apps." It cannot count reels scrolled in TikTok /
 * Instagram themselves; the user logs each reel here.
 * Persistence is local; a server sync function may be injected by the
 * caller (S2's reel endpoints do not exist in this tree — checked —
 * so no server route is invented; when one lands, pass it in).
 */
import { s3Load, s3Save } from './local-store';

export interface ReelSession {
  id: string;
  startedAt: number;
  endedAt: number | null;
  /** topic -> count */
  topics: Record<string, number>;
}

export const REEL_SESSIONS_KEY = 'ali-ai-voice-agent.reel-sessions.v1';

export function listReelSessions(): ReelSession[] {
  return s3Load<ReelSession[]>(REEL_SESSIONS_KEY, []);
}

function saveSessions(sessions: ReelSession[]): void {
  s3Save(REEL_SESSIONS_KEY, sessions);
}

export function startReelSession(): ReelSession {
  const session: ReelSession = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, startedAt: Date.now(), endedAt: null, topics: {} };
  const sessions = listReelSessions();
  sessions.push(session);
  saveSessions(sessions);
  return session;
}

export function activeReelSession(): ReelSession | null {
  const sessions = listReelSessions();
  return sessions.find((s) => s.endedAt === null) ?? null;
}

export function logReel(topic?: string): ReelSession | null {
  const session = activeReelSession();
  if (!session) return null;
  const tag = (topic ?? 'untagged').trim() || 'untagged';
  session.topics[tag] = (session.topics[tag] ?? 0) + 1;
  saveSessions(listReelSessions().map((s) => (s.id === session.id ? session : s)));
  return session;
}

export function endReelSession(): ReelSession | null {
  const session = activeReelSession();
  if (!session) return null;
  session.endedAt = Date.now();
  saveSessions(listReelSessions().map((s) => (s.id === session.id ? session : s)));
  return session;
}

export interface ReelStats {
  total: number;
  perTopic: Array<{ topic: string; count: number; percent: number }>;
  /** Seconds spent in the session (to now when still active). */
  seconds: number;
}

export function reelStats(session: ReelSession, now = Date.now()): ReelStats {
  const total = Object.values(session.topics).reduce((a, b) => a + b, 0);
  const perTopic = Object.entries(session.topics)
    .map(([topic, count]) => ({ topic, count, percent: total > 0 ? Math.round((count / total) * 100) : 0 }))
    .sort((a, b) => b.count - a.count);
  return { total, perTopic, seconds: Math.max(0, Math.round(((session.endedAt ?? now) - session.startedAt) / 1000)) };
}

export const REEL_COUNTER_NOTE =
  'Counts reels you log in this app — it cannot see other apps. Tap +1 (or say "next reel") for each reel you watch.';
