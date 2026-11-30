// @ts-nocheck
/**
 * Tools §AG Stream 6 — #97 Calendar Planner voice action (read-back
 * only). "Add calendar event" stays TXS-backed
 * (create_calendar_event); this action reads the ON-DEVICE planner
 * (src/modules/tools-s6/stores.ts) back to the user. Reads are not
 * counted against the Free gate.
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * list_calendar; until then the intent below is cast.
 */
import type { ActionDefinition, ActionContext, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { planEventsOn, upcomingPlanEvents, dayString } from '../tools-s6/stores';
import { s6, fill } from './tools-s6-strings';

type S6Cmd = { kind: string; dateText?: string | null };
const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

function langOf(ctx?: ActionContext): { lang: 'en' | 'ur'; variant: 'script' | 'roman' } {
  return { lang: ctx?.language === 'ur' ? 'ur' : 'en', variant: ctx?.variant === 'roman' ? 'roman' : 'script' };
}

function formatEvents(events: { title: string; time: string | null }[]): string {
  return events.map((e) => (e.time ? `${e.time} ${e.title}` : e.title)).join('; ');
}

export const listCalendarAction: ActionDefinition = {
  name: 'tools_s6_list_calendar',
  intents: asKinds(['list_calendar']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'list_calendar') return { status: 'invalid', message: 'Not a list_calendar command.' };
    const { lang, variant } = langOf(ctx);
    const now = ctx?.now ?? new Date();
    const dateText = (c.dateText ?? '').trim().toLowerCase();
    if (dateText === 'today' || dateText === 'tomorrow') {
      const d = new Date(now);
      if (dateText === 'tomorrow') d.setDate(d.getDate() + 1);
      const day = dayString(d);
      const events = planEventsOn(day);
      if (events.length === 0) return { status: 'done_locally', message: fill(s6('calendar_empty_day', lang, variant), { date: day }) };
      return { status: 'done_locally', message: fill(s6('calendar_day', lang, variant), { date: day, list: formatEvents(events) }) };
    }
    const today = dayString(now);
    const upcoming = upcomingPlanEvents(today, 7);
    if (upcoming.length === 0) return { status: 'done_locally', message: s6('calendar_upcoming_empty', lang, variant) };
    const list = upcoming.map((e) => `${e.date}${e.time ? ` ${e.time}` : ''} ${e.title}`).join('; ');
    return { status: 'done_locally', message: fill(s6('calendar_upcoming', lang, variant), { list }) };
  },
};
