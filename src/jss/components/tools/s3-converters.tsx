// @ts-nocheck
/**
 * Tools §AG Stream 3 — unit converter panels (#37–#43).
 *
 * - #37–#42 are pure table conversions (tools-s3/converters.ts).
 * - #41 Area includes Pakistani units: acre, kanal, marla.
 * - #43 Currency is LIVE ONLY via GET /api/v1/tools-s3/currency/convert
 *   (same free ExchangeRate-API source as the dollar rate). No rate is
 *   ever invented — a failed fetch shows the honest message with the
 *   snapshot date when a rate is shown. Its route already reserves the
 *   Free-plan use server-side, so this panel does NOT also POST /use
 *   (countServerUse: false on its gate).
 */

import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import type { SectionProps } from '../_shared/SectionKit';
import { readBody } from '../_shared/SectionKit';
import {
  AREA,
  CONVERTERS,
  LENGTH,
  SPEED,
  VOLUME,
  WEIGHT,
  convertTemperature,
  convertToAll,
  convertUnits,
  TEMPERATURE_LABELS,
  type ConverterDef,
  type TemperatureUnit,
} from '../../modules/tools-s3/converters';
import { ToolCard, ToolForm, useToolGate, reqNum } from './s3-shared';

function GenericConverterPanel({
  props,
  converter,
  featureKey,
  featureLabel,
  testId,
  title,
  note,
}: {
  props: SectionProps;
  converter: ConverterDef;
  featureKey: string;
  featureLabel: string;
  testId: string;
  title: string;
  note?: string;
}) {
  const gate = useToolGate(featureKey, featureLabel, props);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState<Array<{ label: string; value: number }> | null>(null);
  return (
    <ToolCard title={title} testId={testId} note={note}>
      <ToolForm
        testId={testId}
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Convert"
        fields={[
          { key: 'value', label: 'Value' },
          {
            key: 'from', label: 'From', type: 'select',
            options: converter.units.map((u) => ({ value: u.id, label: u.label })),
          },
          {
            key: 'to', label: 'To', type: 'select',
            options: converter.units.map((u) => ({ value: u.id, label: u.label })),
          },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const value = reqNum(v, 'value', 'Value');
          if (!v.from || !v.to) throw new Error('Choose both units.');
          const out = convertUnits(converter, value, v.from, v.to);
          const fromLabel = converter.units.find((u) => u.id === v.from)?.label ?? v.from;
          const toLabel = converter.units.find((u) => u.id === v.to)?.label ?? v.to;
          setTable(convertToAll(converter, value, v.from).map(({ unit, value: val }) => ({ label: unit.label, value: val })));
          return [`${value} ${fromLabel} = ${out} ${toLabel}.`];
        }}
      />
      {table ? (
        <ul data-testid={`${testId}-table`}>
          {table.map((row) => (
            <li key={row.label}>
              {row.label}: {row.value}
            </li>
          ))}
        </ul>
      ) : null}
    </ToolCard>
  );
}

export function LengthPanel(props: SectionProps) {
  return (
    <GenericConverterPanel
      props={props}
      converter={LENGTH}
      featureKey="tool_convert_length"
      featureLabel="Length Converter"
      testId="tool-convert-length"
      title="Length Converter"
    />
  );
}

export function WeightPanel(props: SectionProps) {
  return (
    <GenericConverterPanel
      props={props}
      converter={WEIGHT}
      featureKey="tool_convert_weight"
      featureLabel="Weight Converter"
      testId="tool-convert-weight"
      title="Weight Converter"
    />
  );
}

export function TemperaturePanel(props: SectionProps) {
  const gate = useToolGate('tool_convert_temperature', 'Temperature Converter', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Temperature Converter" testId="tool-convert-temperature" note="Celsius, Fahrenheit and Kelvin. Below absolute zero (-273.15 °C) is rejected, not converted.">
      <ToolForm
        testId="tool-convert-temperature"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Convert"
        fields={[
          { key: 'value', label: 'Value' },
          {
            key: 'from', label: 'From', type: 'select',
            options: (Object.keys(TEMPERATURE_LABELS) as TemperatureUnit[]).map((k) => ({ value: k, label: TEMPERATURE_LABELS[k] })),
          },
          {
            key: 'to', label: 'To', type: 'select',
            options: (Object.keys(TEMPERATURE_LABELS) as TemperatureUnit[]).map((k) => ({ value: k, label: TEMPERATURE_LABELS[k] })),
          },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const value = reqNum(v, 'value', 'Value');
          if (!v.from || !v.to) throw new Error('Choose both units.');
          const out = convertTemperature(value, v.from as TemperatureUnit, v.to as TemperatureUnit);
          return [`${value} ${TEMPERATURE_LABELS[v.from as TemperatureUnit]} = ${out} ${TEMPERATURE_LABELS[v.to as TemperatureUnit]}.`];
        }}
      />
    </ToolCard>
  );
}

export function SpeedPanel(props: SectionProps) {
  return (
    <GenericConverterPanel
      props={props}
      converter={SPEED}
      featureKey="tool_convert_speed"
      featureLabel="Speed Converter"
      testId="tool-convert-speed"
      title="Speed Converter"
      note="Kilometres/hour, miles/hour, metres/second and knots."
    />
  );
}

export function AreaPanel(props: SectionProps) {
  return (
    <GenericConverterPanel
      props={props}
      converter={AREA}
      featureKey="tool_convert_area"
      featureLabel="Area Converter"
      testId="tool-convert-area"
      title="Area Converter"
      note="Includes Pakistani units: 1 kanal = 20 marla, 1 acre = 8 kanal. 1 marla = 272.25 sq ft."
    />
  );
}

export function VolumePanel(props: SectionProps) {
  return (
    <GenericConverterPanel
      props={props}
      converter={VOLUME}
      featureKey="tool_convert_volume"
      featureLabel="Volume Converter"
      testId="tool-convert-volume"
      title="Volume Converter"
      note="Millilitres, litres, cubic metres/feet, US and Imperial gallons."
    />
  );
}

const POPULAR_CURRENCIES = ['USD', 'PKR', 'EUR', 'GBP', 'AED', 'SAR', 'INR', 'CNY', 'JPY', 'AUD', 'CAD'];

export function CurrencyPanel(props: SectionProps) {
  // countServerUse: false — the convert route already reserves the
  // Free-plan use server-side; posting /use as well would double-count.
  const gate = useToolGate('tool_currency', 'Currency Converter', { ...props, countServerUse: false });
  const [amount, setAmount] = useState('100');
  const [from, setFrom] = useState('USD');
  const [to, setTo] = useState('PKR');
  const [result, setResult] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchFn = props.fetchFn ?? globalThis.fetch;
  const base = props.baseUrl ?? getApiBaseUrl();

  const convert = async () => {
    setError(null);
    setResult(null);
    if (!gate.check()) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 0) {
      setError('Amount must be a number, zero or more.');
      return;
    }
    try {
      const res = await fetchFn(
        `${base}/tools-s3/currency/convert?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&amount=${encodeURIComponent(String(value))}`,
      );
      const body = await readBody(res as Response);
      const b = (body ?? {}) as Record<string, unknown>;
      const errBody = b.error as { code?: string; message?: string } | undefined;
      if (!res.ok) {
        if (res.status === 429 && errBody?.code === 'free_plan_feature_limit') {
          setError(String(errBody.message ?? 'Free plan daily limit reached.'));
        } else {
          setError('The live currency rate is unavailable right now — no rate is guessed. Try again in a little while.');
        }
        return;
      }
      const converted = b.converted as { amount?: number; rate?: number; date?: string | null } | undefined;
      if (!converted || typeof converted.amount !== 'number') {
        setError('The live currency rate is unavailable right now — no rate is guessed. Try again in a little while.');
        return;
      }
      setResult([
        `${value} ${from} = ${converted.amount} ${to}.`,
        `Rate: 1 ${from} = ${typeof converted.rate === 'number' ? converted.rate : '—'} ${to} (live rate, ${typeof b.date === 'string' ? b.date : 'unknown date'}, ${typeof b.source === 'string' ? b.source : 'ExchangeRate-API'} — daily snapshot, not intraday).`,
      ]);
      gate.recordUse();
    } catch {
      setError('The live currency rate is unavailable right now — no rate is guessed. Try again in a little while.');
    }
  };

  return (
    <ToolCard
      title="Currency Converter"
      testId="tool-currency"
      note="Live rates only, from ExchangeRate-API (open.er-api.com) — the same free source as the dollar rate. Daily snapshot, not intraday; every result carries its snapshot date. If the rate is unavailable, no conversion is shown."
    >
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Amount</span>
        <input data-testid="tool-currency-amount" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>From (currency code)</span>
        <input data-testid="tool-currency-from" type="text" value={from} onChange={(e) => setFrom(e.target.value.toUpperCase())} style={{ width: '100%', padding: 6 }} list="tool-currency-list" />
      </label>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>To (currency code)</span>
        <input data-testid="tool-currency-to" type="text" value={to} onChange={(e) => setTo(e.target.value.toUpperCase())} style={{ width: '100%', padding: 6 }} list="tool-currency-list" />
      </label>
      <datalist id="tool-currency-list">
        {POPULAR_CURRENCIES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <button type="button" data-testid="tool-currency-submit" onClick={() => void convert()} style={{ padding: '8px 14px' }}>Convert</button>
      {gate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{gate.blockedMessage}</p> : null}
      {error ? <p data-testid="tool-currency-error" role="alert" style={{ color: '#a00' }}>{error}</p> : null}
      {result ? (
        <div data-testid="tool-currency-result" style={{ marginTop: 8, background: '#f4f4f4', padding: 8, borderRadius: 6 }}>
          {result.map((l, i) => (
            <p key={i} style={{ margin: '2px 0' }}>{l}</p>
          ))}
        </div>
      ) : null}
    </ToolCard>
  );
}

export { CONVERTERS };
