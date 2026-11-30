// @ts-nocheck
/**
 * Tools §AG Stream 6 — #95 Habit Tracker voice actions (local,
 * this device only). Adds and completions are counted against the
 * client-side Free gate (tool_habit, 10/day); listing is not counted.
 * Streaks are computed from recorded completions only.
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * add_habit / complete_habit / list_habits; until then the intents
 * below are cast.
 */
import type { ActionDefinition, ActionContext, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { addHabit, completeHabitByName, listHabits, habitStreak, habitDoneToday, dayString } from '../tools-s6/stores';
import { reserveToolUse } from '../tools-s6/gate';
import { s6, fill } from './tools-s6-strings';

type S6Cmd = { kind: string; name?: string };
const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

function langOf(ctx?: ActionContext): { lang: 'en' | 'ur'; variant: 'script' | 'roman' } {
  return { lang: ctx?.language === 'ur' ? 'ur' : 'en', variant: ctx?.variant === 'roman' ? 'roman' : 'script' };
}

function gateDenied(ctx: ActionContext | undefined): ActionOutcome | null {
  const gate = reserveToolUse('tool_habit', ctx?.now);
  if (gate.allowed) return null;
  const { lang, variant } = langOf(ctx);
  return { status: 'unavailable', message: fill(s6('gate_limit', lang, variant), { feature: 'Habit Tracker', limit: gate.limit }) };
}

export const addHabitAction: ActionDefinition = {
  name: 'tools_s6_add_habit',
  intents: asKinds(['add_habit']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'add_habit') return { status: 'invalid', message: 'Not an add_habit command.' };
    const { lang, variant } = langOf(ctx);
    const denied = gateDenied(ctx);
    if (denied) return denied;
    const habit = addHabit(c.name ?? '');
    if (!habit) return { status: 'invalid', message: fill(s6('habit_not_found', lang, variant), { name: c.name ?? '' }) };
    return { status: 'saved_locally', message: fill(s6('habit_added', lang, variant), { name: habit.name }) };
  },
};

export const completeHabitAction: ActionDefinition = {
  name: 'tools_s6_complete_habit',
  intents: asKinds(['complete_habit']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'complete_habit') return { status: 'invalid', message: 'Not a complete_habit command.' };
    const { lang, variant } = langOf(ctx);
    const today = dayString(ctx?.now ?? new Date());
    const existing = listHabits().find((h) => h.name.toLowerCase().includes((c.name ?? '').trim().toLowerCase()));
    if (!existing) return { status: 'done_locally', message: fill(s6('habit_not_found', lang, variant), { name: c.name ?? '' }) };
    if (habitDoneToday(existing, today)) {
      return {
        status: 'done_locally',
        message: fill(s6('habit_already_done', lang, variant), { name: existing.name, streak: habitStreak(existing, today) }),
      };
    }
    const denied = gateDenied(ctx);
    if (denied) return denied;
    const done = completeHabitByName(c.name ?? '', today);
    if (!done) return { status: 'done_locally', message: fill(s6('habit_not_found', lang, variant), { name: c.name ?? '' }) };
    return {
      status: 'done_locally',
      message: fill(s6('habit_done', lang, variant), { name: done.name, streak: habitStreak(done, today) }),
    };
  },
};

export const listHabitsAction: ActionDefinition = {
  name: 'tools_s6_list_habits',
  intents: asKinds(['list_habits']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if ((cmd as unknown as S6Cmd).kind !== 'list_habits') return { status: 'invalid', message: 'Not a list_habits command.' };
    const { lang, variant } = langOf(ctx);
    const habits = listHabits();
    if (habits.length === 0) return { status: 'done_locally', message: s6('habits_empty', lang, variant) };
    const today = dayString(ctx?.now ?? new Date());
    const list = habits
      .slice(0, 10)
      .map((h, i) => `${i + 1}. ${h.name} — streak ${habitStreak(h, today)} day(s)${habitDoneToday(h, today) ? ' (done today)' : ''}`)
      .join('; ');
    return { status: 'done_locally', message: fill(s6('habits_list', lang, variant), { list }) };
  },
};
