// @ts-nocheck
/**
 * Tools §AG Stream 6 — #91 To-Do List voice actions (local list).
 * "Add task" stays TXS-backed (create_task); these actions list,
 * complete and clear the ON-DEVICE to-do list (src/modules/tools-s6/
 * stores.ts). Mutations are counted against the client-side Free
 * gate (tool_todo, 10/day); reads are not counted.
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * list_todos / complete_todo / clear_todos; until then the intents
 * below are cast. The cast is removed when the union lands.
 */
import type { ActionDefinition, ActionContext, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { listTodos, completeTodoByTitle, clearCompletedTodos } from '../tools-s6/stores';
import { reserveToolUse } from '../tools-s6/gate';
import { s6, fill } from './tools-s6-strings';

type S6Cmd = { kind: string; title?: string };
const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

function langOf(ctx?: ActionContext): { lang: 'en' | 'ur'; variant: 'script' | 'roman' } {
  return { lang: ctx?.language === 'ur' ? 'ur' : 'en', variant: ctx?.variant === 'roman' ? 'roman' : 'script' };
}

function gateDenied(ctx: ActionContext | undefined): ActionOutcome | null {
  const gate = reserveToolUse('tool_todo', ctx?.now);
  if (gate.allowed) return null;
  const { lang, variant } = langOf(ctx);
  return { status: 'unavailable', message: fill(s6('gate_limit', lang, variant), { feature: 'To-Do List', limit: gate.limit }) };
}

export const listTodosAction: ActionDefinition = {
  name: 'tools_s6_list_todos',
  intents: asKinds(['list_todos']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if ((cmd as unknown as S6Cmd).kind !== 'list_todos') return { status: 'invalid', message: 'Not a list_todos command.' };
    const { lang, variant } = langOf(ctx);
    const todos = listTodos();
    const open = todos.filter((t) => !t.done);
    if (open.length === 0) return { status: 'done_locally', message: s6('todos_empty', lang, variant) };
    const shown = open.slice(0, 10);
    const list = shown.map((t, i) => `${i + 1}. ${t.title}`).join('; ');
    const extra = open.length > 10 ? ` (+${open.length - 10} more)` : '';
    return { status: 'done_locally', message: fill(s6('todos_list', lang, variant), { list: list + extra }) };
  },
};

export const completeTodoAction: ActionDefinition = {
  name: 'tools_s6_complete_todo',
  intents: asKinds(['complete_todo']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'complete_todo') return { status: 'invalid', message: 'Not a complete_todo command.' };
    const { lang, variant } = langOf(ctx);
    const denied = gateDenied(ctx);
    if (denied) return denied;
    const done = completeTodoByTitle(c.title ?? '');
    if (!done) return { status: 'done_locally', message: fill(s6('todo_not_found', lang, variant), { title: c.title ?? '' }) };
    return { status: 'done_locally', message: fill(s6('todo_done', lang, variant), { title: done.title }) };
  },
};

export const clearTodosAction: ActionDefinition = {
  name: 'tools_s6_clear_todos',
  intents: asKinds(['clear_todos']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if ((cmd as unknown as S6Cmd).kind !== 'clear_todos') return { status: 'invalid', message: 'Not a clear_todos command.' };
    const { lang, variant } = langOf(ctx);
    const denied = gateDenied(ctx);
    if (denied) return denied;
    const removed = clearCompletedTodos();
    if (removed === 0) return { status: 'done_locally', message: s6('todos_none_completed', lang, variant) };
    return { status: 'done_locally', message: fill(s6('todos_cleared', lang, variant), { count: removed }) };
  },
};
