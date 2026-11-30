// @ts-nocheck
/**
 * Tools §AG Stream 6 — #92 Shopping List voice actions (local list,
 * this device only). Adds are counted against the client-side Free
 * gate (tool_shopping, 10/day); listing is not counted.
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * add_shopping_item / list_shopping / check_shopping_item; until
 * then the intents below are cast.
 */
import type { ActionDefinition, ActionContext, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { addShoppingItem, listShopping, checkShoppingItemByName } from '../tools-s6/stores';
import { reserveToolUse } from '../tools-s6/gate';
import { s6, fill } from './tools-s6-strings';

type S6Cmd = { kind: string; name?: string; qty?: string | null };
const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

function langOf(ctx?: ActionContext): { lang: 'en' | 'ur'; variant: 'script' | 'roman' } {
  return { lang: ctx?.language === 'ur' ? 'ur' : 'en', variant: ctx?.variant === 'roman' ? 'roman' : 'script' };
}

function gateDenied(ctx: ActionContext | undefined): ActionOutcome | null {
  const gate = reserveToolUse('tool_shopping', ctx?.now);
  if (gate.allowed) return null;
  const { lang, variant } = langOf(ctx);
  return { status: 'unavailable', message: fill(s6('gate_limit', lang, variant), { feature: 'Shopping List', limit: gate.limit }) };
}

export const addShoppingItemAction: ActionDefinition = {
  name: 'tools_s6_add_shopping_item',
  intents: asKinds(['add_shopping_item']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'add_shopping_item') return { status: 'invalid', message: 'Not an add_shopping_item command.' };
    const { lang, variant } = langOf(ctx);
    const denied = gateDenied(ctx);
    if (denied) return denied;
    const item = addShoppingItem(c.name ?? '', c.qty ?? null);
    if (!item) return { status: 'invalid', message: fill(s6('shopping_not_found', lang, variant), { name: c.name ?? '' }) };
    return {
      status: 'saved_locally',
      message: fill(s6('shopping_added', lang, variant), { name: item.name, qty: item.qty ? ` (${item.qty})` : '' }),
    };
  },
};

export const listShoppingAction: ActionDefinition = {
  name: 'tools_s6_list_shopping',
  intents: asKinds(['list_shopping']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if ((cmd as unknown as S6Cmd).kind !== 'list_shopping') return { status: 'invalid', message: 'Not a list_shopping command.' };
    const { lang, variant } = langOf(ctx);
    const items = listShopping().filter((s) => !s.done);
    if (items.length === 0) return { status: 'done_locally', message: s6('shopping_empty', lang, variant) };
    const shown = items.slice(0, 10);
    const list = shown.map((s, i) => `${i + 1}. ${s.name}${s.qty ? ` (${s.qty})` : ''}`).join('; ');
    const extra = items.length > 10 ? ` (+${items.length - 10} more)` : '';
    return { status: 'done_locally', message: fill(s6('shopping_list', lang, variant), { list: list + extra }) };
  },
};

export const checkShoppingItemAction: ActionDefinition = {
  name: 'tools_s6_check_shopping_item',
  intents: asKinds(['check_shopping_item']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'check_shopping_item') return { status: 'invalid', message: 'Not a check_shopping_item command.' };
    const { lang, variant } = langOf(ctx);
    const denied = gateDenied(ctx);
    if (denied) return denied;
    const item = checkShoppingItemByName(c.name ?? '');
    if (!item) return { status: 'done_locally', message: fill(s6('shopping_not_found', lang, variant), { name: c.name ?? '' }) };
    return { status: 'done_locally', message: fill(s6('shopping_checked', lang, variant), { name: item.name }) };
  },
};
