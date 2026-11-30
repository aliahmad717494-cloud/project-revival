// @ts-nocheck
/**
 * S3 — H3-28 Personalized news + content feed + H3-30 Habit coach +
 * H3-47 Public announcement mode.
 *
 * H3-28: the client feed is built from KB topics the user follows
 * (local) plus S2's news endpoint when it exists. The endpoint does
 * NOT exist in this tree (checked: no /api/v1/news route), so the
 * feed currently shows followed-topic items from local content only
 * and labels the news part "news unavailable — no news source in
 * this build". No news is ever invented.
 * H3-30: 21-day habit plans — client tracker over a local plan
 * template, progress shown, reminders via the existing reminder
 * pattern (local reminders store).
 * H3-47: TTS loudspeaker mode — louder, slower, repeated
 * announcements (client-side speechSynthesis settings).
 */
import { s3Load, s3Save } from './local-store';

export interface FeedItem {
  id: string;
  topic: string;
  title: string;
  body: string;
  source: 'local-topic' | 'news';
  at: number;
}

export const FOLLOWED_TOPICS_KEY = 'ali-ai-voice-agent.followed-topics.v1';

export function followedTopics(): string[] {
  return s3Load<string[]>(FOLLOWED_TOPICS_KEY, []);
}

export function followTopic(topic: string): string[] {
  const topics = followedTopics();
  const t = topic.trim();
  if (t && !topics.includes(t)) { topics.push(t); s3Save(FOLLOWED_TOPICS_KEY, topics); }
  return topics;
}

export const NEWS_UNAVAILABLE_NOTE = 'News unavailable — no verified free news source is wired in this build, so no headlines are shown rather than invented ones.';

/** Local-topic feed items (from the user's own followed topics). News items arrive only when a news endpoint exists. */
export function localFeedItems(): FeedItem[] {
  return followedTopics().map((topic, i) => ({
    id: `local-${i}`,
    topic,
    title: `Your topic: ${topic}`,
    body: `You follow ${topic}. New items about it will appear here when a news source is connected.`,
    source: 'local-topic',
    at: Date.now(),
  }));
}

/* ---------------- H3-30 Habit coach ---------------- */

export interface HabitPlan {
  id: string;
  name: string;
  /** Day 1..21 completion flags. */
  days: boolean[];
  startedAt: number;
}

export const HABIT_PLANS_KEY = 'ali-ai-voice-agent.habit-plans.v1';

export function listHabitPlans(): HabitPlan[] {
  return s3Load<HabitPlan[]>(HABIT_PLANS_KEY, []);
}

export function createHabitPlan(name: string): HabitPlan {
  const plan: HabitPlan = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: name.trim(), days: new Array<boolean>(21).fill(false), startedAt: Date.now() };
  const plans = listHabitPlans();
  plans.push(plan);
  s3Save(HABIT_PLANS_KEY, plans);
  return plan;
}

export function markHabitDay(planId: string, day: number, done = true): HabitPlan | null {
  if (day < 1 || day > 21) return null;
  const plans = listHabitPlans();
  const plan = plans.find((p) => p.id === planId);
  if (!plan) return null;
  plan.days[day - 1] = done;
  s3Save(HABIT_PLANS_KEY, plans);
  return plan;
}

export function habitProgress(plan: HabitPlan): { done: number; total: number; percent: number; streak: number } {
  const done = plan.days.filter(Boolean).length;
  let streak = 0;
  for (let i = plan.days.length - 1; i >= 0; i--) {
    if (plan.days[i]) streak += 1; else if (streak > 0) break;
  }
  return { done, total: 21, percent: Math.round((done / 21) * 100), streak };
}

/* ---------------- H3-47 Announcement mode ---------------- */

export interface AnnouncementSettings {
  /** speechSynthesis volume 0–1 (loudspeaker = 1). */
  volume: number;
  /** Speech rate (slower = clearer at distance). */
  rate: number;
  /** How many times the announcement repeats. */
  repeats: number;
}

export const ANNOUNCEMENT_DEFAULTS: AnnouncementSettings = { volume: 1, rate: 0.8, repeats: 2 };

export function announcementUtterances(text: string, settings: AnnouncementSettings = ANNOUNCEMENT_DEFAULTS): Array<{ text: string; volume: number; rate: number }> {
  const out = [];
  for (let i = 0; i < Math.max(1, Math.min(3, settings.repeats)); i++) {
    out.push({ text, volume: Math.min(1, Math.max(0, settings.volume)), rate: settings.rate });
  }
  return out;
}
