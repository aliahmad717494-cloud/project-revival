// @ts-nocheck
/**
 * Tools §AG Stream 3 — calculator panels (#28–#36).
 *
 * Audit notes (binding — do not rebuild):
 * - #30 EMI already existed (server/lib/finance.js calculateEmi +
 *   POST /api/v1/finance/emi + FinanceSection EMI tab). This panel
 *   surfaces the SAME formula on the Tools surface (pure client-side,
 *   same test vectors) — it does not replace the Finance section.
 * - #33 Income tax already existed (POST /api/v1/tax/calc,
 *   admin-entered slabs only). This panel wires it into the Tools
 *   surface and adds the NEW GST add/remove calculator (user-entered
 *   rate, default 18% — Pakistan's standard rate, labelled changeable).
 * - #28 Scientific calculator is a real parser — never eval().
 */

import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { countryNameForCode } from '../../modules/ai/countries';
import type { SectionProps } from '../_shared/SectionKit';
import { authHeaders, readBody } from '../_shared/SectionKit';
import {
  calculateEmi,
  calculateSimpleInterest,
  calculateCompoundInterest,
  calculateProfitLoss,
  calculateGst,
  splitBill,
  unitPrice,
  cheaperPack,
  calculateDiscount,
  priceBeforeDiscount,
  percentageOf,
  whatPercent,
  percentChange,
  percentDifference,
} from '../../modules/tools-s3/calculations';
import { evaluateScientific, SCIENTIFIC_HELP } from '../../modules/tools-s3/scientific';
import { ToolCard, ToolForm, useToolGate, reqNum, optNum } from './s3-shared';

export function ScientificPanel(props: SectionProps) {
  const gate = useToolGate('tool_scientific', 'Scientific Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Scientific Calculator" testId="tool-scientific" note={SCIENTIFIC_HELP}>
      <ToolForm
        testId="tool-scientific"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate"
        fields={[{ key: 'expression', label: 'Expression', type: 'text', placeholder: 'e.g. (12*8+5)/3 or sqrt(144)' }]}
        resultLines={null}
        onCompute={(v) => {
          const expr = (v.expression ?? '').trim();
          if (!expr) throw new Error('Expression is required.');
          const value = evaluateScientific(expr);
          return [`${expr} = ${value}`];
        }}
      />
    </ToolCard>
  );
}

export function PercentagePanel(props: SectionProps) {
  const gate = useToolGate('tool_percentage', 'Percentage Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Percentage Calculator" testId="tool-percentage" note="One tool, three modes (Stage C5, Part F F1). X% of Y = (X/100) × Y. % increase / % decrease = ((to − from) / from) × 100, signed. % difference = |a − b| / ((a + b) / 2) × 100 — relative to the average, a different formula from % change.">
      <ToolForm
        testId="tool-percentage"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate"
        fields={[
          {
            key: 'mode', label: 'Type', type: 'select',
            options: [
              { value: 'of', label: 'X% of Y' },
              { value: 'what', label: 'What percent is X of Y' },
              { value: 'change', label: '% increase / % decrease (from X to Y)' },
              { value: 'difference', label: '% difference between X and Y' },
            ],
          },
          { key: 'a', label: 'First number (X / percent)' },
          { key: 'b', label: 'Second number (Y)' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const mode = v.mode || 'of';
          const a = reqNum(v, 'a', 'First number');
          const b = reqNum(v, 'b', 'Second number');
          if (mode === 'what') return [`${a} is ${whatPercent(a, b)}% of ${b}.`];
          if (mode === 'change') {
            const pct = percentChange(a, b);
            return [`From ${a} to ${b} is a ${Math.abs(pct)}% ${pct >= 0 ? 'increase' : 'decrease'} (((${b} − ${a}) / ${a}) × 100).`];
          }
          if (mode === 'difference') {
            const pct = percentDifference(a, b);
            return [`The % difference between ${a} and ${b} is ${pct}% (|${a} − ${b}| / ((${a} + ${b}) / 2) × 100).`];
          }
          return [`${a}% of ${b} is ${percentageOf(a, b)}.`];
        }}
      />
    </ToolCard>
  );
}

export function EmiPanel(props: SectionProps) {
  const gate = useToolGate('tool_emi', 'EMI Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="EMI Calculator" testId="tool-emi" note="Same formula as the Finance section (server/lib/finance.js calculateEmi). Already existed — surfaced here on the Tools surface.">
      <ToolForm
        testId="tool-emi"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate EMI"
        fields={[
          { key: 'principal', label: 'Loan amount' },
          { key: 'annualRate', label: 'Annual interest rate (%)' },
          { key: 'months', label: 'Months' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const r = calculateEmi({
            principal: reqNum(v, 'principal', 'Loan amount'),
            annualRate: reqNum(v, 'annualRate', 'Annual rate'),
            months: reqNum(v, 'months', 'Months'),
          });
          return [
            `Monthly EMI: ${r.monthlyPayment}.`,
            `Total payment: ${r.totalPayment} — total interest: ${r.totalInterest} over ${r.months} months.`,
          ];
        }}
      />
    </ToolCard>
  );
}

export function InterestPanel(props: SectionProps) {
  const gate = useToolGate('tool_interest', 'Interest Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Interest Calculator" testId="tool-interest" note="Simple or compound interest. Compound defaults to yearly; choose how often it compounds.">
      <ToolForm
        testId="tool-interest"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate interest"
        fields={[
          {
            key: 'mode', label: 'Type', type: 'select',
            options: [
              { value: 'simple', label: 'Simple interest' },
              { value: 'compound', label: 'Compound interest' },
            ],
          },
          { key: 'principal', label: 'Principal amount' },
          { key: 'annualRate', label: 'Annual rate (%)' },
          { key: 'years', label: 'Years' },
          { key: 'compoundsPerYear', label: 'Compounds per year (compound only, default 1)' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const mode = v.mode || 'simple';
          const principal = reqNum(v, 'principal', 'Principal');
          const annualRate = reqNum(v, 'annualRate', 'Annual rate');
          const years = reqNum(v, 'years', 'Years');
          if (mode === 'compound') {
            const r = calculateCompoundInterest({ principal, annualRate, years, compoundsPerYear: optNum(v, 'compoundsPerYear', 1) });
            return [`Compound interest: ${r.interest}.`, `Total: ${r.total} (${r.compoundsPerYear}× per year).`];
          }
          const r = calculateSimpleInterest({ principal, annualRate, years });
          return [`Simple interest: ${r.interest}.`, `Total: ${r.total}.`];
        }}
      />
    </ToolCard>
  );
}

export function ProfitLossPanel(props: SectionProps) {
  const gate = useToolGate('tool_profit_loss', 'Profit & Loss Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Profit & Loss Calculator" testId="tool-profit-loss" note="Profit or loss, margin % (on selling price) and markup % (on cost price).">
      <ToolForm
        testId="tool-profit-loss"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate"
        fields={[
          { key: 'costPrice', label: 'Cost price' },
          { key: 'sellingPrice', label: 'Selling price' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const r = calculateProfitLoss({
            costPrice: reqNum(v, 'costPrice', 'Cost price'),
            sellingPrice: reqNum(v, 'sellingPrice', 'Selling price'),
          });
          return [
            `${r.kind === 'profit' ? 'Profit' : r.kind === 'loss' ? 'Loss' : 'Break-even'}: ${r.amount}.`,
            `Margin: ${r.marginPct}% — markup: ${r.markupPct}%.`,
          ];
        }}
      />
    </ToolCard>
  );
}

export function GstTaxPanel(props: SectionProps) {
  // P6 gap (d): the 18% default is Pakistan's standard GST rate.
  // It is shown as the default ONLY for Pakistan (or when the
  // country is unknown, the pre-P6 behaviour). For any other
  // country the rate field starts empty and the user must enter
  // their own local VAT/GST rate — no per-country VAT table exists
  // in the codebase, so no other country's rate is ever assumed.
  // The income-tax half is Pakistan's FBR slabs either way, and is
  // labelled as such for non-Pakistan users.
  const locationCountry = props.locationCountry ?? null;
  const isNonPk = !!locationCountry && locationCountry.trim().toUpperCase() !== 'PK';
  const countryName = locationCountry ? countryNameForCode(locationCountry) ?? locationCountry : null;
  const gstGate = useToolGate('tool_gst', 'GST / Tax Calculator', props);
  const taxGate = useToolGate('tool_tax', 'GST / Tax Calculator', props);
  const [gstError, setGstError] = useState<string | null>(null);
  const [taxResult, setTaxResult] = useState<string[] | null>(null);
  const [taxError, setTaxError] = useState<string | null>(null);
  const [income, setIncome] = useState('');
  const fetchFn = props.fetchFn ?? globalThis.fetch;
  const base = props.baseUrl ?? getApiBaseUrl();

  const calcTax = async () => {
    setTaxError(null);
    setTaxResult(null);
    if (!taxGate.check()) return;
    const inc = Number(income);
    if (!Number.isFinite(inc) || inc < 0) {
      setTaxError('Annual taxable income is required.');
      return;
    }
    try {
      const res = await fetchFn(`${base}/tax/calc`, {
        method: 'POST',
        headers: authHeaders(props.csrfToken, 'POST'),
        body: JSON.stringify({ income: inc }),
      });
      const body = await readBody(res as Response);
      const error = (body as Record<string, unknown> | null)?.error as { code?: string; message?: string } | undefined;
      if (!res.ok) {
        if (res.status === 503 || error?.code === 'needs_tax_slabs') {
          setTaxError(
            'No tax slabs are stored yet. Tax slabs are entered by the admin with their FBR source. No FBR slab is assumed, so no tax figure is guessed.',
          );
        } else {
          setTaxError('The chat server did not answer — is the server running?');
        }
        return;
      }
      const b = body as Record<string, unknown>;
      setTaxResult([
        `Estimated income tax: ${typeof b.taxPkr === 'number' ? b.taxPkr : '—'} (effective rate ${typeof b.effectiveRatePct === 'number' ? b.effectiveRatePct : '—'}%).`,
        'Estimate from the admin-entered slabs only. This is not tax advice — confirm with FBR / a tax professional before filing.',
      ]);
      taxGate.recordUse();
    } catch {
      setTaxError('The chat server did not answer — is the server running?');
    }
  };

  return (
    <ToolCard
      title="GST / Tax Calculator"
      testId="tool-gst-tax"
      note={isNonPk
        ? `GST is user-entered: 18% is Pakistan's standard rate and does NOT apply in ${countryName ?? 'your country'} — enter your local VAT/GST rate. Income tax below is Pakistan's (POST /api/v1/tax/calc, admin-entered FBR slabs only — no slabs means no guessed figure).`
        : "GST is new (user-entered rate, default 18% — Pakistan's standard rate, change it if yours differs). Income tax already existed (POST /api/v1/tax/calc, admin-entered slabs only — no slabs means no guessed figure)."}
    >
      <h4 style={{ margin: '0 0 4px' }}>GST</h4>
      <ToolForm
        testId="tool-gst"
        gate={gstGate}
        error={gstError}
        setError={setGstError}
        submitLabel="Calculate GST"
        fields={[
          { key: 'amount', label: 'Amount' },
          { key: 'ratePct', label: isNonPk ? 'GST / VAT rate (%) — your local rate' : 'GST rate (%)', placeholder: isNonPk ? 'Enter your local rate' : '18' },
          {
            key: 'mode', label: 'Mode', type: 'select',
            options: [
              { value: 'add', label: 'Add GST on top' },
              { value: 'remove', label: 'Price already includes GST' },
            ],
          },
        ]}
        resultLines={null}
        onCompute={(v) => {
          if (isNonPk && !(v.ratePct ?? '').trim()) {
            throw new Error(`Enter your local GST/VAT rate — 18% is Pakistan's standard rate and does not apply in ${countryName ?? 'your country'}.`);
          }
          const r = calculateGst({
            amount: reqNum(v, 'amount', 'Amount'),
            ratePct: optNum(v, 'ratePct', 18),
            mode: v.mode === 'remove' ? 'remove' : 'add',
          });
          if (r.mode === 'add') return [`GST: ${r.gstAmount}.`, `Total with GST: ${r.grossAmount}.`];
          return [`GST included: ${r.gstAmount}.`, `Net amount: ${r.netAmount}.`];
        }}
      />
      <h4 style={{ margin: '16px 0 4px' }}>Income tax (admin slabs)</h4>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>{isNonPk ? 'Annual taxable income (PKR — Pakistan tax slabs, FBR)' : 'Annual taxable income (PKR)'}</span>
        <input data-testid="tool-tax-income" type="number" value={income} onChange={(e) => setIncome(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <button type="button" data-testid="tool-tax-submit" onClick={() => void calcTax()} style={{ padding: '8px 14px' }}>Calculate tax</button>
      {taxGate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{taxGate.blockedMessage}</p> : null}
      {taxError ? <p data-testid="tool-tax-error" role="alert" style={{ color: '#a00' }}>{taxError}</p> : null}
      {taxResult ? (
        <div data-testid="tool-tax-result" style={{ marginTop: 8, background: '#f4f4f4', padding: 8, borderRadius: 6 }}>
          {taxResult.map((l, i) => (
            <p key={i} style={{ margin: '2px 0' }}>{l}</p>
          ))}
        </div>
      ) : null}
    </ToolCard>
  );
}

export function SplitBillPanel(props: SectionProps) {
  const gate = useToolGate('tool_split_bill', 'Split Bill Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Split Bill Calculator" testId="tool-split-bill" note="Split a bill evenly, with an optional tip.">
      <ToolForm
        testId="tool-split-bill"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Split the bill"
        fields={[
          { key: 'total', label: 'Bill total' },
          { key: 'people', label: 'Number of people' },
          { key: 'tipPct', label: 'Tip (%) — optional' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const r = splitBill({
            total: reqNum(v, 'total', 'Bill total'),
            people: reqNum(v, 'people', 'Number of people'),
            tipPct: optNum(v, 'tipPct', 0),
          });
          return [
            `${r.people} people share ${r.grandTotal} — ${r.perPerson} each.`,
            r.tipPct > 0 ? `Includes ${r.tipPct}% tip (${r.tipAmount}).` : 'No tip added.',
          ];
        }}
      />
    </ToolCard>
  );
}

export function UnitPricePanel(props: SectionProps) {
  const gate = useToolGate('tool_unit_price', 'Unit Price Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Unit Price Calculator" testId="tool-unit-price" note="Price per unit — compare two packs to find the cheaper buy.">
      <ToolForm
        testId="tool-unit-price"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Compare"
        fields={[
          { key: 'priceA', label: 'Pack A price' },
          { key: 'qtyA', label: 'Pack A quantity' },
          { key: 'unit', label: 'Unit (e.g. kg, litre, piece)', type: 'text' },
          { key: 'priceB', label: 'Pack B price (optional — to compare)' },
          { key: 'qtyB', label: 'Pack B quantity (optional)' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const unit = (v.unit || 'unit').trim() || 'unit';
          const a = unitPrice({ price: reqNum(v, 'priceA', 'Pack A price'), quantity: reqNum(v, 'qtyA', 'Pack A quantity'), unit });
          const lines = [`Pack A: ${a.pricePerUnit} per ${a.unit}.`];
          const hasB = (v.priceB ?? '').trim() !== '' || (v.qtyB ?? '').trim() !== '';
          if (hasB) {
            const b = unitPrice({ price: reqNum(v, 'priceB', 'Pack B price'), quantity: reqNum(v, 'qtyB', 'Pack B quantity'), unit });
            lines.push(`Pack B: ${b.pricePerUnit} per ${b.unit}.`);
            const cheaper = cheaperPack(
              { price: reqNum(v, 'priceA', 'Pack A price'), quantity: reqNum(v, 'qtyA', 'Pack A quantity') },
              { price: reqNum(v, 'priceB', 'Pack B price'), quantity: reqNum(v, 'qtyB', 'Pack B quantity') },
            );
            lines.push(cheaper === 'tie' ? 'Both packs cost the same per unit.' : cheaper === 'a' ? 'Pack A is cheaper per unit.' : 'Pack B is cheaper per unit.');
          }
          return lines;
        }}
      />
    </ToolCard>
  );
}

export function DiscountPanel(props: SectionProps) {
  const gate = useToolGate('tool_discount', 'Discount Calculator', props);
  const [error, setError] = useState<string | null>(null);
  const [error2, setError2] = useState<string | null>(null);
  return (
    <ToolCard title="Discount Calculator" testId="tool-discount" note="Price after a discount — or work backwards to the original price.">
      <ToolForm
        testId="tool-discount"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate discount"
        fields={[
          { key: 'price', label: 'Original price' },
          { key: 'discountPct', label: 'Discount (%)' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const r = calculateDiscount({
            price: reqNum(v, 'price', 'Original price'),
            discountPct: reqNum(v, 'discountPct', 'Discount'),
          });
          return [`You pay: ${r.finalPrice}.`, `You save: ${r.discountAmount} (${r.discountPct}% off).`];
        }}
      />
      <h4 style={{ margin: '16px 0 4px' }}>Find the original price</h4>
      <ToolForm
        testId="tool-discount-reverse"
        gate={gate}
        error={error2}
        setError={setError2}
        submitLabel="Find original price"
        fields={[
          { key: 'finalPrice', label: 'Price after discount' },
          { key: 'discountPct', label: 'Discount (%)' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const original = priceBeforeDiscount({
            finalPrice: reqNum(v, 'finalPrice', 'Price after discount'),
            discountPct: reqNum(v, 'discountPct', 'Discount'),
          });
          return [`Original price was: ${original}.`];
        }}
      />
    </ToolCard>
  );
}
