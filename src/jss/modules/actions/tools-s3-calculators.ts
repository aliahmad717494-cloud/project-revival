// @ts-nocheck
/**
 * Tools §AG Stream 3 — voice actions, calculators (#28–#36).
 *
 * COORDINATOR WIRING: see tools-s3-fitness.ts header. Kinds are added
 * to parser.ts by the coordinator; slot shapes are documented in
 * tools-s3-intents.ts.
 *
 * Honest limits (binding):
 * - #28 Scientific calculator is a real parser (tools-s3/scientific.ts)
 *   — NEVER eval(). Spoken maths words (plus/times/divided by/…) are
 *   translated to operators first.
 * - #30 EMI uses the same formula as server/lib/finance.js calculateEmi.
 * - #33 Income tax calls the EXISTING server route POST /api/v1/tax/calc
 *   (admin-entered slabs only). No slabs → the honest 503 message,
 *   never an invented FBR slab. GST (add/remove) is pure maths with a
 *   user-entered rate (panel default 18%, Pakistan's standard rate,
 *   labelled as changeable).
 */

import type { ActionDefinition, ActionOutcome } from './types';
import {
  calculateEmi,
  calculateSimpleInterest,
  calculateCompoundInterest,
  calculateProfitLoss,
  calculateGst,
  splitBill,
  unitPrice,
  calculateDiscount,
  percentageOf,
  whatPercent,
  percentChange,
} from '../tools-s3/calculations';
import { evaluateScientific, ScientificParseError } from '../tools-s3/scientific';
import { normaliseNumbers } from './tools-s3-intents';
import { TOOLS_S3_STRINGS } from './tools-s3-strings';
import {
  numSlot,
  strSlot,
  slotsOf,
  langOf,
  invalidNeed,
  doneMessage,
  gateVoiceUse,
  infoBase,
  fetchJson,
  fmtNum,
  needMessage,
} from './tools-s3-common';
import type { ToolS3Kind } from './tools-s3-intents';

function kindOf(cmd: unknown): ToolS3Kind {
  return String(slotsOf(cmd).kind ?? '') as ToolS3Kind;
}

function badKind(kind: ToolS3Kind): ActionOutcome {
  return { status: 'invalid', message: `Not a ${kind} command.` };
}

/** "12 times 8 plus 5" / "square root of 144" → "12*8+5" / "sqrt(144)". */
export function spokenToExpression(raw: string): string {
  let s = normaliseNumbers(raw.toLowerCase());
  s = s
    .replace(/\bsquare root of\s*/g, 'sqrt(')
    .replace(/\bmultiplied by\b/g, '*')
    .replace(/\bdivided by\b/g, '/')
    .replace(/\btimes\b/g, '*')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\bover\b/g, '/')
    .replace(/\bsquared\b/g, '^2')
    .replace(/\bcubed\b/g, '^3')
    .replace(/\bto the power of\b/g, '^')
    .replace(/\bpower\b/g, '^')
    .replace(/\bpercent of\b/g, '% of')
    .replace(/\bwhat is\b/g, '')
    .replace(/\bcalculate\b/g, '')
    .replace(/\bka hisaab\b/g, '')
    .replace(/\bhisaab\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Close the sqrt( opened by "square root of 144" (no closing paren spoken).
  const opens = (s.match(/\(/g) ?? []).length;
  const closes = (s.match(/\)/g) ?? []).length;
  if (opens > closes) s += ')'.repeat(opens - closes);
  // "50 % of 200" → "(50/100)*200" — the % operator alone is modulo.
  s = s.replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/g, '($1/100)*$2');
  return s;
}

export const toolsS3CalculatorActions: ActionDefinition[] = [
  {
    name: 'tool_scientific',
    intents: ['tool_scientific' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_scientific') return badKind('tool_scientific');
      const raw = strSlot(cmd, 'expression') ?? '';
      if (!raw.trim()) return invalidNeed('tool_scientific', ctx);
      const expression = spokenToExpression(raw);
      if (!/[0-9]/.test(expression)) return invalidNeed('tool_scientific', ctx);
      const gated = gateVoiceUse('tool_scientific', 'Scientific Calculator', ctx);
      if (gated) return gated;
      try {
        const value = evaluateScientific(expression);
        return doneMessage('tool_scientific', ctx, [expression, fmtNum(value)]);
      } catch (e) {
        if (e instanceof ScientificParseError) {
          return { status: 'invalid', message: `I could not work that out: ${e.message}` };
        }
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Could not calculate that.' };
      }
    },
  },
  {
    name: 'tool_percentage',
    intents: ['tool_percentage' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_percentage') return badKind('tool_percentage');
      const lang = langOf(ctx);
      const mode = strSlot(cmd, 'mode') ?? 'of';
      const a = numSlot(cmd, 'a');
      const b = numSlot(cmd, 'b');
      if (a === undefined || b === undefined) return invalidNeed('tool_percentage', ctx);
      const gated = gateVoiceUse('tool_percentage', 'Percentage Calculator', ctx);
      if (gated) return gated;
      try {
        let msg: string;
        if (mode === 'what') {
          const pct = whatPercent(a, b);
          msg =
            lang === 'en'
              ? `${fmtNum(a)} is ${fmtNum(pct)}% of ${fmtNum(b)}.`
              : lang === 'ur'
                ? `${fmtNum(a)}، ${fmtNum(b)} کا ${fmtNum(pct)}٪ ہے۔`
                : `${fmtNum(a)}, ${fmtNum(b)} ka ${fmtNum(pct)}% hai.`;
        } else if (mode === 'change') {
          const pct = percentChange(a, b);
          const dir = pct >= 0 ? 'increase' : 'decrease';
          const dirUr = pct >= 0 ? 'اضافہ' : 'کمی';
          const dirRoman = pct >= 0 ? 'izafa' : 'kami';
          msg =
            lang === 'en'
              ? `From ${fmtNum(a)} to ${fmtNum(b)} is a ${fmtNum(Math.abs(pct))}% ${dir}.`
              : lang === 'ur'
                ? `${fmtNum(a)} سے ${fmtNum(b)} تک ${fmtNum(Math.abs(pct))}٪ ${dirUr} ہے۔`
                : `${fmtNum(a)} se ${fmtNum(b)} tak ${fmtNum(Math.abs(pct))}% ${dirRoman} hai.`;
        } else {
          const value = percentageOf(a, b);
          msg =
            lang === 'en'
              ? `${fmtNum(a)}% of ${fmtNum(b)} is ${fmtNum(value)}.`
              : lang === 'ur'
                ? `${fmtNum(b)} کا ${fmtNum(a)}٪، ${fmtNum(value)} ہے۔`
                : `${fmtNum(b)} ka ${fmtNum(a)}%, ${fmtNum(value)} hai.`;
        }
        return { status: 'done_locally', message: msg };
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid percentage input.' };
      }
    },
  },
  {
    name: 'tool_emi',
    intents: ['tool_emi' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_emi') return badKind('tool_emi');
      const principal = numSlot(cmd, 'principal');
      const annualRate = numSlot(cmd, 'annualRate');
      const months = numSlot(cmd, 'months');
      if (principal === undefined || annualRate === undefined || months === undefined) {
        return invalidNeed('tool_emi', ctx);
      }
      const gated = gateVoiceUse('tool_emi', 'EMI Calculator', ctx);
      if (gated) return gated;
      try {
        const r = calculateEmi({ principal, annualRate, months });
        return doneMessage('tool_emi', ctx, [
          fmtNum(r.monthlyPayment),
          fmtNum(r.totalPayment),
          fmtNum(r.totalInterest),
          fmtNum(r.months),
        ]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid EMI input.' };
      }
    },
  },
  {
    name: 'tool_interest',
    intents: ['tool_interest' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_interest') return badKind('tool_interest');
      const lang = langOf(ctx);
      const mode = strSlot(cmd, 'mode') ?? 'simple';
      const principal = numSlot(cmd, 'principal');
      const annualRate = numSlot(cmd, 'annualRate');
      const years = numSlot(cmd, 'years');
      if (principal === undefined || annualRate === undefined || years === undefined) {
        return invalidNeed('tool_interest', ctx);
      }
      const gated = gateVoiceUse('tool_interest', 'Interest Calculator', ctx);
      if (gated) return gated;
      try {
        const label = mode === 'compound' ? 'Compound' : 'Simple';
        const labelUr = mode === 'compound' ? 'مرکب' : 'سادہ';
        const labelRoman = mode === 'compound' ? 'compound' : 'simple';
        const r =
          mode === 'compound'
            ? calculateCompoundInterest({ principal, annualRate, years })
            : calculateSimpleInterest({ principal, annualRate, years });
        const msg =
          lang === 'en'
            ? `${label} interest on ${fmtNum(principal)} at ${fmtNum(annualRate)}% for ${fmtNum(years)} years is ${fmtNum(r.interest)} — total ${fmtNum(r.total)}.`
            : lang === 'ur'
              ? `${fmtNum(principal)} پر ${fmtNum(annualRate)}٪ کی شرح سے ${fmtNum(years)} سال کے لیے ${labelUr} سود ${fmtNum(r.interest)} ہے — کل ${fmtNum(r.total)}۔`
              : `${fmtNum(principal)} par ${fmtNum(annualRate)}% ki rate se ${fmtNum(years)} saal ke liye ${labelRoman} interest ${fmtNum(r.interest)} hai — kul ${fmtNum(r.total)}.`;
        return { status: 'done_locally', message: msg };
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid interest input.' };
      }
    },
  },
  {
    name: 'tool_profit_loss',
    intents: ['tool_profit_loss' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_profit_loss') return badKind('tool_profit_loss');
      const lang = langOf(ctx);
      const costPrice = numSlot(cmd, 'costPrice');
      const sellingPrice = numSlot(cmd, 'sellingPrice');
      if (costPrice === undefined || sellingPrice === undefined) return invalidNeed('tool_profit_loss', ctx);
      const gated = gateVoiceUse('tool_profit_loss', 'Profit & Loss Calculator', ctx);
      if (gated) return gated;
      try {
        const r = calculateProfitLoss({ costPrice, sellingPrice });
        const kindWord =
          r.kind === 'profit' ? (lang === 'en' ? 'profit' : lang === 'ur' ? 'نفع' : 'nafa')
          : r.kind === 'loss' ? (lang === 'en' ? 'loss' : lang === 'ur' ? 'نقصان' : 'nuqsan')
          : lang === 'en' ? 'break-even — no profit, no loss' : lang === 'ur' ? 'برابر — نہ نفع نہ نقصان' : 'barabar — na nafa na nuqsan';
        const msg =
          lang === 'en'
            ? `Cost ${fmtNum(r.costPrice)}, selling ${fmtNum(r.sellingPrice)}: ${kindWord} of ${fmtNum(r.amount)} (margin ${fmtNum(r.marginPct)}%, markup ${fmtNum(r.markupPct)}%).`
            : lang === 'ur'
              ? `قیمت خرید ${fmtNum(r.costPrice)}، قیمت فروخت ${fmtNum(r.sellingPrice)}: ${kindWord} ${fmtNum(r.amount)} (مارجن ${fmtNum(r.marginPct)}٪، مارک اپ ${fmtNum(r.markupPct)}٪)۔`
              : `Qeemat khareed ${fmtNum(r.costPrice)}, qeemat farokht ${fmtNum(r.sellingPrice)}: ${kindWord} ${fmtNum(r.amount)} (margin ${fmtNum(r.marginPct)}%, markup ${fmtNum(r.markupPct)}%).`;
        return { status: 'done_locally', message: msg };
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid profit/loss input.' };
      }
    },
  },
  {
    name: 'tool_gst',
    intents: ['tool_gst' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_gst') return badKind('tool_gst');
      const lang = langOf(ctx);
      const mode = strSlot(cmd, 'mode') ?? 'add';
      const amount = numSlot(cmd, 'amount');
      const ratePct = numSlot(cmd, 'ratePct');
      if (amount === undefined || ratePct === undefined) return invalidNeed('tool_gst', ctx);
      const gated = gateVoiceUse('tool_gst', 'GST / Tax Calculator', ctx);
      if (gated) return gated;
      try {
        const r = calculateGst({ amount, ratePct, mode: mode === 'remove' ? 'remove' : 'add' });
        const msg =
          lang === 'en'
            ? mode === 'remove'
              ? `Price ${fmtNum(amount)} includes ${fmtNum(ratePct)}% GST: GST is ${fmtNum(r.gstAmount)}, net amount ${fmtNum(r.netAmount)}.`
              : `GST at ${fmtNum(ratePct)}% on ${fmtNum(amount)} is ${fmtNum(r.gstAmount)} — total with GST ${fmtNum(r.grossAmount)}.`
            : lang === 'ur'
              ? mode === 'remove'
                ? `قیمت ${fmtNum(amount)} میں ${fmtNum(ratePct)}٪ جی ایس ٹی شامل ہے: جی ایس ٹی ${fmtNum(r.gstAmount)}، خالص رقم ${fmtNum(r.netAmount)}۔`
                : `${fmtNum(amount)} پر ${fmtNum(ratePct)}٪ جی ایس ٹی ${fmtNum(r.gstAmount)} ہے — جی ایس ٹی سمیت کل ${fmtNum(r.grossAmount)}۔`
              : mode === 'remove'
                ? `Qeemat ${fmtNum(amount)} mein ${fmtNum(ratePct)}% GST shamil hai: GST ${fmtNum(r.gstAmount)}, khalis raqam ${fmtNum(r.netAmount)}.`
                : `${fmtNum(amount)} par ${fmtNum(ratePct)}% GST ${fmtNum(r.gstAmount)} hai — GST samet kul ${fmtNum(r.grossAmount)}.`;
        return { status: 'done_locally', message: msg };
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid GST input.' };
      }
    },
  },
  {
    name: 'tool_tax',
    intents: ['tool_tax' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: false,
    run: async (cmd, ctx): Promise<ActionOutcome> => {
      if (kindOf(cmd) !== 'tool_tax') return badKind('tool_tax');
      const lang = langOf(ctx);
      const income = numSlot(cmd, 'income');
      if (income === undefined) return invalidNeed('tool_tax', ctx);
      const year = numSlot(cmd, 'year');
      const gated = gateVoiceUse('tool_tax', 'GST / Tax Calculator', ctx);
      if (gated) return gated;
      try {
        const res = await fetchJson(ctx, `${infoBase(ctx)}/tax/calc`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(ctx.csrfToken ? { 'X-CSRF-Token': ctx.csrfToken } : {}),
          },
          body: JSON.stringify({ income, ...(year !== undefined ? { year } : {}) }),
        });
        const body = (res.body ?? {}) as Record<string, unknown>;
        const error = body.error as Record<string, unknown> | undefined;
        if (!res.ok) {
          if (res.status === 503 || error?.code === 'needs_tax_slabs') {
            return { status: 'unavailable', message: TOOLS_S3_STRINGS.tool_tax.unavailable![lang] };
          }
          return {
            status: 'unavailable',
            message:
              lang === 'en'
                ? 'I could not work out the tax — the chat server is unreachable right now.'
                : lang === 'ur'
                  ? 'میں ٹیکس نہیں نکال سکا — چیٹ سرور ابھی دستیاب نہیں ہے۔'
                  : 'Main tax nahi nikal saka — chat server abhi dastiyab nahi hai.',
          };
        }
        const tax = typeof body.taxPkr === 'number' ? body.taxPkr : null;
        const rate = typeof body.effectiveRatePct === 'number' ? body.effectiveRatePct : null;
        if (tax === null) {
          return { status: 'unavailable', message: needMessage('tool_tax', ctx) };
        }
        const msg =
          lang === 'en'
            ? `Estimated income tax on ${fmtNum(income)} is ${fmtNum(tax)}${rate !== null ? ` (effective rate ${fmtNum(rate)}%)` : ''}. Estimate from the admin-entered slabs only — confirm with FBR or a tax professional before filing.`
            : lang === 'ur'
              ? `${fmtNum(income)} پر تخمینی انکم ٹیکس ${fmtNum(tax)} ہے${rate !== null ? ` (موثر شرح ${fmtNum(rate)}٪)` : ''}۔ یہ صرف ایڈمن کے درج کردہ سلیبز کا تخمینہ ہے — فائل کرنے سے پہلے ایف بی آر یا ٹیکس ماہر سے تصدیق کریں۔`
              : `${fmtNum(income)} par takhmeeni income tax ${fmtNum(tax)} hai${rate !== null ? ` (effective rate ${fmtNum(rate)}%)` : ''}. Yeh sirf admin ke darj kardah slabs ka takhmeena hai — file karne se pehle FBR ya tax expert se tasdeeq karein.`;
        return { status: 'done_locally', message: msg };
      } catch {
        return {
          status: 'unavailable',
          message:
            lang === 'en'
              ? 'I could not work out the tax — the chat server is unreachable right now.'
              : lang === 'ur'
                ? 'میں ٹیکس نہیں نکال سکا — چیٹ سرور ابھی دستیاب نہیں ہے۔'
                : 'Main tax nahi nikal saka — chat server abhi dastiyab nahi hai.',
        };
      }
    },
  },
  {
    name: 'tool_split_bill',
    intents: ['tool_split_bill' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_split_bill') return badKind('tool_split_bill');
      const total = numSlot(cmd, 'total');
      const people = numSlot(cmd, 'people');
      const tipPct = numSlot(cmd, 'tipPct') ?? 0;
      if (total === undefined || people === undefined) return invalidNeed('tool_split_bill', ctx);
      const gated = gateVoiceUse('tool_split_bill', 'Split Bill Calculator', ctx);
      if (gated) return gated;
      try {
        const r = splitBill({ total, people, tipPct });
        const tipNote =
          r.tipPct > 0
            ? langOf(ctx) === 'en'
              ? ` (includes ${fmtNum(r.tipPct)}% tip)`
              : langOf(ctx) === 'ur'
                ? ` (${fmtNum(r.tipPct)}٪ ٹپ سمیت)`
                : ` (${fmtNum(r.tipPct)}% tip samet)`
            : '';
        return doneMessage('tool_split_bill', ctx, [
          fmtNum(r.people),
          fmtNum(r.grandTotal),
          fmtNum(r.perPerson),
          tipNote,
        ]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid split-bill input.' };
      }
    },
  },
  {
    name: 'tool_unit_price',
    intents: ['tool_unit_price' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_unit_price') return badKind('tool_unit_price');
      const price = numSlot(cmd, 'price');
      const quantity = numSlot(cmd, 'quantity');
      const unit = strSlot(cmd, 'unit') ?? 'unit';
      if (price === undefined || quantity === undefined) return invalidNeed('tool_unit_price', ctx);
      const gated = gateVoiceUse('tool_unit_price', 'Unit Price Calculator', ctx);
      if (gated) return gated;
      try {
        const r = unitPrice({ price, quantity, unit });
        return doneMessage('tool_unit_price', ctx, [fmtNum(r.pricePerUnit), r.unit]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid unit-price input.' };
      }
    },
  },
  {
    name: 'tool_discount',
    intents: ['tool_discount' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_discount') return badKind('tool_discount');
      const price = numSlot(cmd, 'price');
      const discountPct = numSlot(cmd, 'discountPct');
      if (price === undefined || discountPct === undefined) return invalidNeed('tool_discount', ctx);
      const gated = gateVoiceUse('tool_discount', 'Discount Calculator', ctx);
      if (gated) return gated;
      try {
        const r = calculateDiscount({ price, discountPct });
        return doneMessage('tool_discount', ctx, [
          fmtNum(r.discountPct),
          fmtNum(r.finalPrice),
          fmtNum(r.discountAmount),
        ]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid discount input.' };
      }
    },
  },
];
