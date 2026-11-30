// @ts-nocheck
/**
 * S3 — G31 Full offline mode (offline queue + sync) + G36 Auto-reconnect.
 *
 * What works offline (honest banner — see OFFLINE_WORKS / OFFLINE_NEEDS_INTERNET):
 * wake-word, knowledge base, local actions, reminders, notes, calculator.
 * What needs internet: provider chat, live rates (dollar/gold/fuel live
 * fetch), live weather, translation via MyMemory.
 *
 * Queue: actions taken while offline (reminders, notes, bills) are
 * stored locally and synced when back online. Sync is attempted through
 * an injected `syncOne` function supplied by the caller (the server
 * routes for these live in other tracks — this module NEVER invents a
 * server route; when no sync function is supplied the item stays queued
 * and the UI says "waiting for connection").
 * G36: `handleConnectivityChange(online)` re-syncs the queue on the
 * browser 'online' event and reports the back-online state; on
 * 'offline' it shows the offline banner.
 */
import { s3Load, s3Save } from './local-store';

export const OFFLINE_WORKS = ['Wake-word "Hey Ali" (on-device)', 'Knowledge-base answers', 'Local actions (time, reminders, notes, tasks)', 'Calculator'] as const;
export const OFFLINE_NEEDS_INTERNET = ['Provider chat (AI answers)', 'Live dollar / gold / fuel rates', 'Live weather', 'Translation (MyMemory)'] as const;

export const OFFLINE_BANNER =
  'You are offline. Works now: wake-word, knowledge base, local actions, reminders, notes. Needs internet: provider chat, live rates, live weather, translation. Actions you take now are queued and will sync when you are back online.';

export type QueuedActionKind = 'reminder' | 'note' | 'bill';

export interface QueuedAction {
  id: string;
  kind: QueuedActionKind;
  payload: Record<string, unknown>;
  createdAt: number;
  attempts: number;
}

export const OFFLINE_QUEUE_KEY = 'ali-ai-voice-agent.offline-queue.v1';

export function loadQueue(): QueuedAction[] {
  return s3Load<QueuedAction[]>(OFFLINE_QUEUE_KEY, []);
}

export function enqueueOfflineAction(kind: QueuedActionKind, payload: Record<string, unknown>): QueuedAction {
  const item: QueuedAction = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    payload,
    createdAt: Date.now(),
    attempts: 0,
  };
  const q = loadQueue();
  q.push(item);
  s3Save(OFFLINE_QUEUE_KEY, q);
  return item;
}

export function removeQueuedAction(id: string): void {
  s3Save(OFFLINE_QUEUE_KEY, loadQueue().filter((q) => q.id !== id));
}

export interface SyncResult {
  synced: number;
  remaining: number;
  failedIds: string[];
}

/**
 * Try to sync every queued action through the caller's sync function.
 * An item is removed only when syncOne resolves true; failures stay
 * queued (attempts incremented) and are reported, never silently dropped.
 */
export async function syncOfflineQueue(
  syncOne: (item: QueuedAction) => Promise<boolean>,
): Promise<SyncResult> {
  const queue = loadQueue();
  let synced = 0;
  const failedIds: string[] = [];
  for (const item of queue) {
    let ok = false;
    try { ok = await syncOne(item); } catch { ok = false; }
    if (ok) { removeQueuedAction(item.id); synced += 1; }
    else {
      failedIds.push(item.id);
      s3Save(OFFLINE_QUEUE_KEY, loadQueue().map((q) => (q.id === item.id ? { ...q, attempts: q.attempts + 1 } : q)));
    }
  }
  return { synced, remaining: loadQueue().length, failedIds };
}

export type ConnectivityState = 'online' | 'offline';

export interface ConnectivityChange {
  state: ConnectivityState;
  banner: string | null;
  /** True when a sync should be attempted now (just came back online with queued items). */
  shouldSync: boolean;
}

export function handleConnectivityChange(online: boolean): ConnectivityChange {
  if (online) {
    const pending = loadQueue().length;
    return {
      state: 'online',
      banner: pending > 0 ? `Back online — syncing ${pending} queued action${pending === 1 ? '' : 's'}.` : 'Back online.',
      shouldSync: pending > 0,
    };
  }
  return { state: 'offline', banner: OFFLINE_BANNER, shouldSync: false };
}

/** Browser online status, feature-safe (defaults to online when unknown). */
export function isBrowserOnline(): boolean {
  try { return typeof navigator === 'undefined' ? true : navigator.onLine !== false; } catch { return true; }
}
