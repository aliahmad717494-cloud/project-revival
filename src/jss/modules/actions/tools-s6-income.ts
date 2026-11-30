// @ts-nocheck
/**
 * Tools §AG Stream 6 — #94 Income Tracker voice actions (local,
 * this device only). Adds are counted against the client-side
 * Free gate (tool_income, 10/day); the monthly total read is not
 * counted. Amounts are recorded in the signed-in owner's currency
 * (P1 fix, 25 Nov 2026 — App scopes the store to the account on
 * login; with no owner set the add returns null and nothing is
 * recorded). Totals and read-backs use the entry's own currency.
 *
 * NOTE (coordinator): the ParsedCommand union in parser.ts gains
 * add_income / list_income; until then the intents below are cast.
 */
import type { ActionDefinition, ActionContext, ActionOutcome } from './types';
import type { ParsedCommand } from '../command-engine/parser';
import { addIncome, incomeTotalForMonth, dayString } from '../tools-s6/stores';
import { reserveToolUse } from '../tools-s6/gate';
import { currencyCodeForCountry, formatMoney } from '../currency/country-currency';
import { s6, fill } from './tools-s6-strings';

type S6Cmd = { kind: string; amount?: string | number; source?: string; month?: string | null };
const asKinds = (kinds: string[]) => kinds as unknown as ParsedCommand['kind'][];

function langOf(ctx?: ActionContext): { lang: 'en' | 'ur'; variant: 'script' | 'roman' } {
  return { lang: ctx?.language === 'ur' ? 'ur' : 'en', variant: ctx?.variant === 'roman' ? 'roman' : 'script' };
}

const MONTH_NAMES: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

/** Resolve "March 2026" / "2026-03" / null → "YYYY-MM" for the current month. */
export function resolveIncomeMonth(month: string | null | undefined, now: Date = new Date()): string {
  if (typeof month === 'string' && /^\d{4}-\d{2}$/.test(month.trim())) return month.trim();
  const m = typeof month === 'string' ? month.trim().toLowerCase().match(/^([a-z]+)\s+(\d{4})$/) : null;
  if (m && MONTH_NAMES[m[1]]) return `${m[2]}-${MONTH_NAMES[m[1]]}`;
  return dayString(now).slice(0, 7);
}

export const addIncomeAction: ActionDefinition = {
  name: 'tools_s6_add_income',
  intents: asKinds(['add_income']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'add_income') return { status: 'invalid', message: 'Not an add_income command.' };
    const { lang, variant } = langOf(ctx);
    const amount = typeof c.amount === 'number' ? c.amount : Number(String(c.amount ?? '').replace(/,/g, ''));
    if (!Number.isFinite(amount) || amount <= 0 || !c.source?.trim()) {
      return { status: 'invalid', message: s6('income_invalid', lang, variant) };
    }
    const gate = reserveToolUse('tool_income', ctx?.now);
    if (!gate.allowed) {
      return { status: 'unavailable', message: fill(s6('gate_limit', lang, variant), { feature: 'Income Tracker', limit: gate.limit }) };
    }
    const entry = addIncome(amount, c.source, dayString(ctx?.now ?? new Date()));
    if (!entry) return { status: 'invalid', message: s6('income_invalid', lang, variant) };
    return {
      status: 'saved_locally',
      message: fill(s6('income_added', lang, variant), {
        // P1 fix: the entry's own currency, never the viewer's — a PKR
        // amount is never read back as USD. (App scopes the store to
        // the signed-in account on login; with no owner set the add
        // above returns null and this branch is never reached.)
        amount: formatMoney(entry.amount, entry.currency), source: entry.source, date: entry.date,
      }),
    };
  },
};

export const listIncomeAction: ActionDefinition = {
  name: 'tools_s6_list_income',
  intents: asKinds(['list_income']),
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const c = cmd as unknown as S6Cmd;
    if (c.kind !== 'list_income') return { status: 'invalid', message: 'Not a list_income command.' };
    const { lang, variant } = langOf(ctx);
    const month = resolveIncomeMonth(c.month, ctx?.now ?? new Date());
    const currency = currencyCodeForCountry(ctx?.locationCountry) ?? 'PKR';
    const total = incomeTotalForMonth(month, currency);
    if (total <= 0) return { status: 'done_locally', message: fill(s6('income_none_month', lang, variant), { month }) };
    return {
      status: 'done_locally',
      message: fill(s6('income_month', lang, variant), { month, total: formatMoney(total, currency) }),
    };
  },
};
