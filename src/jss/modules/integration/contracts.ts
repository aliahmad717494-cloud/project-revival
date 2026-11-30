// @ts-nocheck
/** Phase 4 — Integration contract with TXS / Tempo (NOT connected in Phase 1).
 *  Typed action contracts + runtime validation. No network calls here, no secrets.
 *  A future integration must call these through an authenticated, permission-checked
 *  TXS API — never directly against the TXS database, never with keys in the client.
 *
 *  Stream 8 (completion item 13) — TRANSPORT NOW EXISTS (see
 *  src/modules/integration/transport.ts, mapping.ts, auth.ts, and
 *  docs/TXS-CONNECTION.md): the 4 TXS-backed contracts (create_task,
 *  create_calendar_event, start_focus, get_daily_summary) execute
 *  through TxsTransport; weather/fuel/prayer are LIVE via the local
 *  info backend (Stream 7); create_reminder is local; set_alarm has
 *  no home. This file's shapes are unchanged — it stays the payload
 *  validation layer. */

import type { ParsedCommand } from '../command-engine/parser';

export type IntegrationActionName =
  | 'create_task' | 'create_calendar_event' | 'set_alarm' | 'create_reminder'
  | 'get_weather' | 'get_fuel_price' | 'start_focus' | 'get_daily_summary'
  | 'get_prayer_times';

export interface IntegrationAction<TPayload> {
  name: IntegrationActionName;
  description: string;
  /** Payload the TXS API must receive. */
  payload: TPayload;
  /** TXS permission the caller must hold (checked server-side). */
  requiredPermission: string;
}

export interface CreateTaskPayload { title: string; dueAt?: string | null; notes?: string | null }
export interface CreateCalendarEventPayload { title: string; startAt: string; endAt?: string | null; notes?: string | null }
export interface SetAlarmPayload { time: string; label?: string | null; recurring?: string | null }
export interface CreateReminderPayload { text: string; remindAt?: string | null }
export interface GetWeatherPayload { place?: string | null }
export interface GetFuelPricePayload { fuel?: 'petrol' | 'diesel' | null; country?: string | null }
export interface StartFocusPayload { minutes?: number | null; taskId?: string | null }
export interface GetDailySummaryPayload { date?: string | null }
export interface GetPrayerTimesPayload { place?: string | null; date?: string | null }

export type ContractPayload =
  | CreateTaskPayload | CreateCalendarEventPayload | SetAlarmPayload | CreateReminderPayload
  | GetWeatherPayload | GetFuelPricePayload | StartFocusPayload | GetDailySummaryPayload
  | GetPrayerTimesPayload;

export const CONTRACTS: Record<IntegrationActionName, { description: string; requiredPermission: string }> = {
  create_task: { description: 'Create a task in TXS / Tempo.', requiredPermission: 'tasks:create' },
  create_calendar_event: { description: 'Create a calendar event in TXS / Tempo.', requiredPermission: 'calendar:create' },
  set_alarm: { description: 'Set an alarm for the signed-in user.', requiredPermission: 'alarms:create' },
  create_reminder: { description: 'Create a reminder in TXS / Tempo.', requiredPermission: 'reminders:create' },
  get_weather: { description: 'Read current weather for a place.', requiredPermission: 'weather:read' },
  get_fuel_price: { description: 'Read the current fuel price.', requiredPermission: 'fuel:read' },
  start_focus: { description: 'Start a focus session in TXS / Tempo.', requiredPermission: 'focus:start' },
  get_daily_summary: { description: 'Read the TXS daily summary.', requiredPermission: 'summary:read' },
  get_prayer_times: { description: 'Read prayer times for a place and date.', requiredPermission: 'prayer:read' },
};

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}
function isIsoDate(v: unknown): boolean {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v));
}

/** Validate a payload against its contract. Returns errors, never throws. */
export function validateContract(name: IntegrationActionName, payload: unknown): ValidationResult {
  const errors: string[] = [];
  if (typeof payload !== 'object' || payload === null) return { ok: false, errors: ['payload must be an object'] };
  const p = payload as Record<string, unknown>;
  switch (name) {
    case 'create_task':
      if (!isNonEmptyString(p.title)) errors.push('title is required');
      if (p.dueAt !== undefined && p.dueAt !== null && !isIsoDate(p.dueAt)) errors.push('dueAt must be an ISO date');
      break;
    case 'create_calendar_event':
      if (!isNonEmptyString(p.title)) errors.push('title is required');
      if (!isIsoDate(p.startAt)) errors.push('startAt must be an ISO date');
      if (p.endAt !== undefined && p.endAt !== null && !isIsoDate(p.endAt)) errors.push('endAt must be an ISO date');
      break;
    case 'set_alarm':
      if (!isNonEmptyString(p.time)) errors.push('time is required');
      break;
    case 'create_reminder':
      if (!isNonEmptyString(p.text)) errors.push('text is required');
      if (p.remindAt !== undefined && p.remindAt !== null && !isIsoDate(p.remindAt)) errors.push('remindAt must be an ISO date');
      break;
    case 'get_weather': case 'get_fuel_price': case 'get_daily_summary': case 'get_prayer_times':
      break; // all fields optional
    case 'start_focus':
      if (p.minutes !== undefined && p.minutes !== null && (typeof p.minutes !== 'number' || p.minutes <= 0)) {
        errors.push('minutes must be a positive number');
      }
      break;
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Build a typed action envelope. Phase 1 only — no transport attached. */
export function buildAction<T extends ContractPayload>(name: IntegrationActionName, payload: T): IntegrationAction<T> {
  return { name, description: CONTRACTS[name].description, payload, requiredPermission: CONTRACTS[name].requiredPermission };
}

/* ------------------------------------------------------------------ */
/* AI routing markers (ULTIMATE MASTER §7, Stream S7). Additive only: */
/* no existing contract shape, payload, or behaviour is changed.     */
/* The local parser ALWAYS runs first. The 9 TXS intents + greeting   */
/* + stop never need AI and keep working offline; ONLY an `unknown`   */
/* turn may be routed to AI, and only when a provider is configured.  */
/* `stop` is not a parser kind yet (Stream S8 / parser owns it) — it */
/* is listed here so the marker already covers it as local-only.      */
/* ------------------------------------------------------------------ */

/** Parser kinds the router can decide on, including the future `stop` kind. */
export type RoutableIntentKind = ParsedCommand['kind'] | 'stop';

/** Intents that are always handled locally and must never be sent to AI. */
export const LOCAL_ONLY_INTENT_KINDS: ReadonlySet<RoutableIntentKind> = new Set([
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

/** Intents that MAY be routed to AI when a provider is configured: `unknown` only. */
export const AI_ROUTABLE_INTENT_KINDS: ReadonlySet<RoutableIntentKind> = new Set(['unknown']);

/** True only for turns that may be routed to AI when a provider is configured. */
export function mayRouteToAi(kind: RoutableIntentKind): boolean {
  return kind === 'unknown';
}

