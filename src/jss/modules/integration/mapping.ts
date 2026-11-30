// @ts-nocheck
/**
 * TXS contract mapping (Stream 8 — TXS/TEMPO CONNECTION, completion item 13).
 *
 * Maps each of the 9 voice contracts to its real home. Verified against
 * TXS `server/src/actions.ts` (80 actions) and `drizzle/` 0001–0009:
 *
 * | Voice contract          | Home        | TXS action / local home                        |
 * |-------------------------|-------------|------------------------------------------------|
 * | create_task             | TXS         | createTask (actions.ts:1598)                   |
 * | create_calendar_event   | TXS *       | createCalendarEvent (actions.ts:3277) — *live- |
 * |                         |             | blocked until migration 0011 exists (see below)|
 * | set_alarm               | NONE        | No TXS alarm action; no device alarm.          |
 * | create_reminder         | LOCAL       | localStorage reminders (this device only).     |
 * | get_weather             | LOCAL-INFO  | Live via local info backend (Stream 7,        |
 * |                         |             | /api/v1/info/weather → Open-Meteo). TXS has   |
 * |                         |             | getWeather, but the local path is live, free   |
 * |                         |             | and needs no TXS sign-in, so it is the home.   |
 * | get_fuel_price          | LOCAL-INFO  | Live via local info backend (Stream 7,        |
 * |                         |             | /api/v1/info/fuel-prices). TXS getFuelPrices  |
 * |                         |             | exists but is not the path used.               |
 * | start_focus             | TXS †       | saveActiveTimer (actions.ts:2867) — nearest    |
 * |                         |             | neighbour; NO dedicated startFocus action      |
 * |                         |             | exists. Countdown mode, version-checked.       |
 * | get_daily_summary       | TXS         | getDailySummary (actions.ts:3397)              |
 * | get_prayer_times        | LOCAL-INFO  | Live via local info backend (Stream 7,        |
 * |                         |             | /api/v1/info/prayer-times → Aladhan). TXS has |
 * |                         |             | getPrayerTimes, but the local path is live.    |
 *
 * † start_focus mapping (explicit, not a guess): a focus start is a
 *   countdown timer — saveActiveTimer(mode:'countdown', phase:'work',
 *   countdownTarget: minutes*60, startedAtMs: now). It is
 *   version-checked: expectedVersion 0 succeeds only when no timer is
 *   running; an existing timer answers { ok:false, conflict:true } and
 *   is reported as "a focus timer is already running in TXS". The
 *   `subjectId` is deliberately OMITTED, so the call never touches the
 *   migration-0012 subject-link columns. The `active_timers` table
 *   exists since migration 0005, so no new migration is needed for it.
 *
 * * create_calendar_event: the mapping is defined, but TXS answers
 *   MIGRATION_NOT_APPLIED until migration 0011 creates the
 *   `calendar_events` table. 0011 does NOT exist as a file in TXS
 *   drizzle/; the reviewed SQL + rollback already exist at
 *   ~/workspace/tempo-backups/master-final-sql-review-2026-11-14/
 *   (_0011-apply-v1.sql / _0011-rollback-v1.sql) and are reported as
 *   the single item needing Ali's confirmation — NOT applied here.
 *
 * Permissions: the contracts' `requiredPermission` strings
 * (tasks:create, calendar:create, …) have NO TXS equivalent — TXS
 * enforces ownership (profile-scoped rows) + admin/super-admin roles,
 * not those strings. The strings stay as contract metadata only; the
 * server-side check that matters is TXS's own `requireCaller` (the
 * Supabase JWT in `accessToken`).
 *
 * Nothing here makes a network call. `mapToTxsArgs` is pure (inputs →
 * TXS args), `formatTxsResult` turns a TXS JSON reply into the one
 * sentence the user hears, and `getContractAvailability` is the
 * per-action state the UI + diagnostics show.
 */
import type { IntegrationActionName } from './contracts';
import { hasTxsAccessToken } from './auth';
import {
  getTxsTransport,
  getTxsServerConfigured,
  TxsCallError,
  type TxsTransportState,
} from './transport';
import type { ActionOutcome } from '../actions/types';
import {
  validateContract,
  type ContractPayload,
  type CreateTaskPayload,
  type CreateCalendarEventPayload,
  type GetDailySummaryPayload,
  type StartFocusPayload,
} from './contracts';

/** The 13 account timezones TXS accepts for calendar events (planner.ts:40). */
export const TXS_ACCOUNT_TIMEZONES = [
  'UTC', 'Asia/Karachi', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore',
  'Europe/London', 'Europe/Rome', 'Europe/Berlin',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Australia/Sydney',
] as const;

export type ContractHome = 'txs' | 'local' | 'local-info' | 'none';

/** Per-action availability state shown in the UI + diagnostics. Never a fake success. */
export type ContractAvailabilityState = 'available' | 'needs_sign_in' | 'not_available' | 'not_connected';

export interface ContractAvailability {
  contract: IntegrationActionName;
  home: ContractHome;
  /** TXS action name, or null when the contract has no TXS action. */
  txsAction: string | null;
  state: ContractAvailabilityState;
  /** One honest sentence: what works, what is missing, and what to do. */
  detail: string;
  /** Migration that must exist before this contract can succeed live (0011 for calendar). */
  blockedByMigration?: string;
}

export const TXS_ACTION_FOR_CONTRACT: Record<
  IntegrationActionName,
  { txsAction: string | null; home: ContractHome }
> = {
  create_task: { txsAction: 'createTask', home: 'txs' },
  create_calendar_event: { txsAction: 'createCalendarEvent', home: 'txs' },
  set_alarm: { txsAction: null, home: 'none' },
  create_reminder: { txsAction: null, home: 'local' },
  get_weather: { txsAction: 'getWeather', home: 'local-info' },
  get_fuel_price: { txsAction: 'getFuelPrices', home: 'local-info' },
  start_focus: { txsAction: 'saveActiveTimer', home: 'txs' },
  get_daily_summary: { txsAction: 'getDailySummary', home: 'txs' },
  get_prayer_times: { txsAction: 'getPrayerTimes', home: 'local-info' },
};

/** TXS actions the proxy will ever forward (server/lib/txs-proxy.js mirrors this).
 * §AB (19 Nov 2026, Stream 3): the read side grew by three — getState,
 * getCountrySports, getHijriInfo — so the bridge's read methods can reach
 * every TXS feature the agent already shows locally. */
export const TXS_ACTION_ALLOWLIST: readonly string[] = [
  'createTask', 'createCalendarEvent', 'saveActiveTimer',
  'getWeather', 'getFuelPrices', 'getDailySummary', 'getPrayerTimes',
  'getState', 'getCountrySports', 'getHijriInfo',
];

/** Contracts whose TXS action cannot succeed until this migration exists. */
export const MIGRATION_BLOCKED_CONTRACTS: Partial<Record<IntegrationActionName, string>> = {
  create_calendar_event: '0011',
};

export const LOCAL_INFO_DETAIL =
  'Live on this device via the local info backend — no TXS sign-in needed.';
export const LOCAL_REMINDER_DETAIL =
  'Saved on this device only (local storage). TXS sync is not connected.';
export const NO_ALARM_DETAIL =
  'No alarm was set: TXS / Tempo has no alarm action and this device has no alarm. Say “remind me …” for a local reminder instead.';

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `voice-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
  }
}

function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function deviceTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === 'string' && (TXS_ACCOUNT_TIMEZONES as readonly string[]).includes(tz)) return tz;
  } catch {
    /* fall through to UTC */
  }
  return 'UTC';
}

export interface MapTxsArgsOptions {
  now?: Date;
  timezone?: string;
}

/**
 * Map a validated contract payload to the TXS action + args TXS expects.
 * Pure — no network, no token, no side effects. Throws on a payload
 * shape it cannot map (callers validate first via validateContract).
 */
export function mapToTxsArgs(
  name: IntegrationActionName,
  payload: ContractPayload,
  opts: MapTxsArgsOptions = {},
): { action: string; args: Record<string, unknown> } {
  const now = opts.now ?? new Date();
  switch (name) {
    case 'create_task': {
      const p = payload as CreateTaskPayload;
      return {
        action: 'createTask',
        args: {
          id: newId(),
          name: p.title,
          createdDate: localDateKey(now),
          description: p.notes ?? '',
          dueDate: p.dueAt ? p.dueAt.slice(0, 10) : '',
        },
      };
    }
    case 'create_calendar_event': {
      const p = payload as CreateCalendarEventPayload;
      const startAtMs = Date.parse(p.startAt);
      return {
        action: 'createCalendarEvent',
        args: {
          id: newId(),
          title: p.title,
          description: p.notes ?? '',
          category: 'personal',
          startAtMs,
          endAtMs: p.endAt ? Date.parse(p.endAt) : null,
          allDay: false,
          timezone: opts.timezone ?? deviceTimezone(),
        },
      };
    }
    case 'start_focus': {
      const p = payload as StartFocusPayload;
      const minutes = p.minutes ?? 25;
      return {
        action: 'saveActiveTimer',
        args: {
          expectedVersion: 0,
          sessionId: newId(),
          taskId: p.taskId ?? null,
          taskName: 'Focus',
          timetableEntryId: null,
          mode: 'countdown',
          phase: 'work',
          elapsedBase: 0,
          startedAtMs: now.getTime(),
          countdownTarget: minutes * 60,
          pomoWork: 0,
          pomoBreak: 0,
          note: '',
          distractions: 0,
          sessionStartMs: now.getTime(),
          // subjectId deliberately omitted: never touches the 0012 columns.
        },
      };
    }
    case 'get_daily_summary': {
      const p = payload as GetDailySummaryPayload;
      const args: Record<string, unknown> = {};
      if (p.date) args.today = p.date.slice(0, 10);
      return { action: 'getDailySummary', args };
    }
    default:
      throw new Error(
        `Contract “${name}” has no TXS mapping — it is served locally (reminder, weather, fuel, prayer) or has no home (alarm).`,
      );
  }
}

/* ------------------------------------------------------------------ */
/* Result formatting — TXS JSON → the one sentence the user hears.     */
/* Unknown shapes are reported as unknown, never rendered as fact.     */
/* ------------------------------------------------------------------ */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** Format a TXS reply for one contract. `title`/`minutes` echo the request (never TXS data). */
export function formatTxsResult(
  name: IntegrationActionName,
  result: unknown,
  echo: { title?: string; minutes?: number } = {},
): string {
  if (name === 'create_task') {
    if (isRecord(result) && result.ok === true) {
      return `Task “${echo.title ?? 'Untitled'}” created in TXS / Tempo.`;
    }
    return 'TXS answered, but the reply did not confirm the task was created — check TXS / Tempo before assuming it saved.';
  }
  if (name === 'create_calendar_event') {
    if (isRecord(result) && result.ok === true) {
      return `Calendar event “${echo.title ?? 'Untitled'}” created in TXS / Tempo.`;
    }
    if (isRecord(result) && typeof result.error === 'string' && result.error.startsWith('MIGRATION_NOT_APPLIED')) {
      return 'That calendar event was not created: TXS needs migration 0011 (the calendar_events table), which is reviewed but not applied yet. Ask Ali to confirm applying it first.';
    }
    return 'TXS answered, but the reply did not confirm the event was created — check TXS / Tempo before assuming it saved.';
  }
  if (name === 'start_focus') {
    if (isRecord(result) && result.ok === false && result.conflict === true) {
      return 'A focus timer is already running in TXS / Tempo — I did not start a second one. Finish or clear it in TXS first.';
    }
    if (isRecord(result) && result.ok === true) {
      return `Focus timer started in TXS / Tempo for ${echo.minutes ?? 25} minutes.`;
    }
    return 'TXS answered, but the reply did not confirm a focus timer started — check TXS / Tempo before assuming it is running.';
  }
  if (name === 'get_daily_summary') {
    if (isRecord(result) && result.ok === true) {
      const completed = isRecord(result.completedToday) ? result.completedToday : {};
      const pending = isRecord(result.pending) ? result.pending : {};
      const tasksDone = asNumber(completed.tasks) ?? 0;
      const focusMinutes = asNumber(completed.focusMinutes) ?? 0;
      const sessions = asNumber(completed.sessions) ?? 0;
      const tasksPending = asNumber(pending.tasks) ?? 0;
      const date = asString(result.date) ?? 'today';
      return (
        `In TXS / Tempo for ${date}: ${tasksDone} task${tasksDone === 1 ? '' : 's'} done, ` +
        `${sessions} focus session${sessions === 1 ? '' : 's'} (${focusMinutes} minutes), ${tasksPending} task${tasksPending === 1 ? '' : 's'} still pending.`
      );
    }
    return 'TXS answered, but the daily summary was not in the expected shape — nothing was reported as fact.';
  }
  return 'TXS answered, but the reply was not in the expected shape — nothing was reported as fact.';
}

/* ------------------------------------------------------------------ */
/* Availability — the per-action state the UI + diagnostics show.      */
/* ------------------------------------------------------------------ */

export function getContractAvailability(
  name: IntegrationActionName,
  opts: { transportState?: TxsTransportState; signedIn?: boolean; serverConfigured?: boolean | null } = {},
): ContractAvailability {
  const { txsAction, home } = TXS_ACTION_FOR_CONTRACT[name];
  const transportState = opts.transportState ?? getTxsTransport().describe().state;
  const signedIn = opts.signedIn ?? hasTxsAccessToken();
  const serverConfigured = opts.serverConfigured ?? getTxsServerConfigured();
  const blockedByMigration = MIGRATION_BLOCKED_CONTRACTS[name];

  if (home === 'local') {
    return {
      contract: name, home, txsAction, state: 'available', detail: LOCAL_REMINDER_DETAIL,
    };
  }
  if (home === 'none') {
    return {
      contract: name, home, txsAction, state: 'not_available', detail: NO_ALARM_DETAIL,
    };
  }
  if (home === 'local-info') {
    return {
      contract: name, home, txsAction, state: 'available',
      detail: `${LOCAL_INFO_DETAIL} (TXS ${txsAction} also exists, but is not the path used.)`,
    };
  }
  // home === 'txs'
  if (blockedByMigration) {
    return {
      contract: name, home, txsAction, state: 'not_available',
      detail:
        `TXS ${txsAction} needs migration ${blockedByMigration} (the calendar_events table), which is reviewed but NOT applied. ` +
        'The mapping is ready; the live call will fail MIGRATION_NOT_APPLIED until Ali confirms applying it.',
      blockedByMigration,
    };
  }
  if (transportState === 'not_configured' || serverConfigured === false) {
    return {
      contract: name, home, txsAction, state: 'not_connected',
      detail:
        serverConfigured === false
          ? 'The voice-agent server reports no TXS endpoint configured (TXS_ACTIONS_URL is unset). Nothing is sent to TXS.'
          : 'TXS endpoint is not configured on the voice-agent server (TXS_ACTIONS_URL is unset). Nothing is sent to TXS.',
    };
  }
  if (serverConfigured === null) {
    // Unconfirmed is reported as not-connected, never as available:
    // the endpoint status is only known after a probe (Settings →
    // TXS / Tempo connection → Refresh status) or a real call, and
    // either one reports the exact reason if it fails.
    return {
      contract: name, home, txsAction, state: 'not_connected',
      detail:
        'TXS endpoint status has not been confirmed yet — open Settings → Commands & Integrations → TXS / Tempo connection and refresh the status, or try the command: a failed call reports the exact reason.',
    };
  }
  if (!signedIn) {
    return {
      contract: name, home, txsAction, state: 'needs_sign_in',
      detail: `Sign in to TXS / Tempo with your own account and paste your access token here — then “${name}” can call TXS ${txsAction} as you.`,
    };
  }
  return {
    contract: name, home, txsAction, state: 'available',
    detail: `Ready — calls TXS ${txsAction} as the signed-in user.`,
  };
}

export function listContractAvailability(
  opts: { transportState?: TxsTransportState; signedIn?: boolean; serverConfigured?: boolean | null } = {},
): ContractAvailability[] {
  return (Object.keys(TXS_ACTION_FOR_CONTRACT) as IntegrationActionName[]).map((name) =>
    getContractAvailability(name, opts),
  );
}

/* ------------------------------------------------------------------ */
/* One shared executor for the 4 TXS-backed actions. Validates the     */
/* contract payload, maps it, calls the transport, formats the reply.  */
/* Returns not_connected (never a fake success) for every failure.     */
/* ------------------------------------------------------------------ */

export async function executeTxsContract(
  name: IntegrationActionName,
  payload: ContractPayload,
  opts: { accessToken?: string | null; now?: Date; title?: string; minutes?: number } = {},
): Promise<ActionOutcome> {
  const validation = validateContract(name, payload);
  if (!validation.ok) {
    return { status: 'invalid', message: `Invalid ${name}: ${validation.errors.join('; ')}` };
  }
  const accessToken = opts.accessToken ?? null;
  if (!accessToken) {
    return {
      status: 'not_connected',
      message:
        'TXS sign-in is needed: sign in to TXS / Tempo with your own account and paste your access token in Settings → Commands & Integrations → TXS / Tempo connection. Nothing was sent to TXS.',
    };
  }
  let mapped: { action: string; args: Record<string, unknown> };
  try {
    mapped = mapToTxsArgs(name, payload, { now: opts.now });
  } catch (e) {
    return { status: 'invalid', message: e instanceof Error ? e.message : `Cannot map ${name} to a TXS call.` };
  }
  const args = { ...mapped.args, accessToken };
  let result: unknown;
  try {
    result = await getTxsTransport().call(mapped.action, args, { accessToken });
  } catch (e) {
    if (e instanceof TxsCallError) {
      return { status: 'not_connected', message: e.message };
    }
    return {
      status: 'not_connected',
      message: `The TXS call (${mapped.action}) failed unexpectedly: ${e instanceof Error ? e.message : String(e)} Nothing was treated as saved or read.`,
    };
  }
  // TXS answered but the effect did not happen (e.g. focus-timer conflict).
  if (isRecord(result) && result.ok === false) {
    const message = formatTxsResult(name, result, { title: opts.title, minutes: opts.minutes });
    return { status: 'unavailable', message };
  }
  return {
    status: 'done_remote',
    message: formatTxsResult(name, result, { title: opts.title, minutes: opts.minutes }),
  };
}
