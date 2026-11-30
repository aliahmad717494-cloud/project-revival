// @ts-nocheck
/**
 * Action: get_txs_overview — "my TXS day" (§AB, 19 Nov 2026, Stream 3,
 * TXS/Tempo integration).
 *
 * Reads the signed-in user's own TXS / Tempo state in ONE call
 * (`getState` via the Stream 8 transport → voice-agent proxy → TXS
 * actions endpoint) and speaks it back as counts: tasks pending / due
 * today, today's timetable entries, the running focus timer, overdue
 * assignments, and whether manual calendar events persist yet
 * (migration 0011). No number is ever invented: without a token or
 * endpoint the outcome is `not_connected`; a TXS reply without a
 * tasks array is `unavailable`, never rendered as fact.
 *
 * NOTE — coordinator step LANDED (§AB, 19 Nov 2026): the parser kind
 * `get_txs_overview` exists now (parser.ts + language-patterns.ts +
 * registry), the forward-compat cast is gone, and the action is
 * reachable by voice ("my TXS day" / "mera TXS day").
 */
import { getTxsAccessToken } from '../integration/auth';
import { getTxsTransport, TxsCallError } from '../integration/transport';
import type { ActionDefinition, ActionOutcome } from './types';

export const GET_TXS_OVERVIEW_INTENT = 'get_txs_overview';

/** Device-local YYYY-MM-DD key (same rule as integration/mapping.ts). */
function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function taskStatus(v: unknown): string | null {
  return isRecord(v) && typeof v.status === 'string' ? v.status : null;
}

function entryDate(v: unknown): string | null {
  return isRecord(v) && typeof v.date === 'string' ? v.date : null;
}

function taskDueDate(v: unknown): string | null {
  return isRecord(v) && typeof v.dueDate === 'string' ? v.dueDate : null;
}

/**
 * Format a TXS getState reply as the one spoken summary. `today` is the
 * device-local date key the call was made with. Unknown shapes return
 * null (the caller reports `unavailable` instead of inventing a day).
 *
 * NOTE: getState has NO `ok` field (unlike getDailySummary) — its
 * response IS the state object, so a `tasks` array is the success
 * signal, exactly as the TXS client reads it (`stateQ.data?.tasks`).
 */
export function formatTxsOverview(result: unknown, today: string): string | null {
  if (!isRecord(result) || !Array.isArray(result.tasks)) return null;
  const tasks = asArray(result.tasks);
  const entries = asArray(result.timetableEntries);
  const assignments = asArray(result.assignments);
  const pending = tasks.filter((t) => taskStatus(t) !== 'completed');
  const doneToday = tasks.filter((t) => taskStatus(t) === 'completed' && taskDueDate(t) === today);
  const dueToday = pending.filter((t) => taskDueDate(t) === today);
  const entriesToday = entries.filter((e) => entryDate(e) === today);
  const overdue = assignments.filter((a) => taskStatus(a) === 'overdue');
  const timer = isRecord(result.activeTimer) ? result.activeTimer : null;
  const timerName = timer && typeof timer.taskName === 'string' && timer.taskName.length > 0 ? timer.taskName : null;
  const calendarAvailable = result.calendarPersistenceAvailable === true;

  const parts = [
    `In TXS / Tempo for ${today}: ${pending.length} task${pending.length === 1 ? '' : 's'} still pending` +
    (dueToday.length > 0 ? ` (${dueToday.length} due today)` : '') +
    `, ${doneToday.length} done today, ${entriesToday.length} timetable ${entriesToday.length === 1 ? 'entry' : 'entries'} today` +
    (overdue.length > 0 ? `, ${overdue.length} overdue assignment${overdue.length === 1 ? '' : 's'}` : '') + '.',
  ];
  if (timerName) {
    parts.push(`A focus timer is running on “${timerName}” in TXS / Tempo.`);
  }
  if (!calendarAvailable) {
    parts.push('Manual calendar events are not saved in TXS yet — migration 0011 is reviewed but not applied.');
  }
  return parts.join(' ');
}

export const getTxsOverviewAction: ActionDefinition = {
  name: 'get_txs_overview',
  // Coordinator step landed (§AB, 19 Nov 2026): the parser kind exists
  // now, so the cast is gone and the action is reachable by voice.
  intents: [GET_TXS_OVERVIEW_INTENT],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if ((cmd as { kind: string }).kind !== GET_TXS_OVERVIEW_INTENT) {
      return { status: 'invalid', message: 'Not a get_txs_overview command.' };
    }
    const accessToken = getTxsAccessToken();
    if (getTxsTransport().kind === 'null' || !accessToken) {
      return {
        status: 'not_connected',
        message: !accessToken
          ? 'TXS sign-in is needed: sign in to TXS / Tempo with your own account and paste your access token in Settings → Commands & Integrations → TXS / Tempo connection. No TXS day was read.'
          : 'TXS / Tempo is not connected: no TXS endpoint is configured on the voice-agent server. This intent was parsed locally only and no TXS day was read.',
      };
    }
    const today = localDateKey(ctx?.now ?? new Date());
    let result: unknown;
    try {
      result = await getTxsTransport().call('getState', { accessToken, today }, { accessToken });
    } catch (e) {
      if (e instanceof TxsCallError) {
        return { status: 'not_connected', message: e.message };
      }
      return {
        status: 'not_connected',
        message: `The TXS call (getState) failed unexpectedly: ${e instanceof Error ? e.message : String(e)} Nothing was treated as read.`,
      };
    }
    const message = formatTxsOverview(result, today);
    if (message === null) {
      return {
        status: 'unavailable',
        message: 'TXS answered, but the reply did not contain your Tempo state — nothing was reported as fact. Check TXS / Tempo before assuming anything.',
      };
    }
    return { status: 'done_remote', message };
  },
};
