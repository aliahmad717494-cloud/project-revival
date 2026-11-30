// @ts-nocheck
/**
 * Tools §AG Stream 3 — pure unit converters (#37–#43, except currency
 * rates which are live and live in server/lib/tools-s3-rates.js).
 *
 * All converters are PURE table lookups through a base unit — no
 * network, no Date. Factors are standard SI/imperial definitions.
 *
 * Pakistani area units (#41): 1 marla = 272.25 sq ft = 25.29285264 sq m;
 * 1 kanal = 20 marla; 1 acre = 8 kanal = 160 marla = 4,046.8564224 sq m.
 */

export interface UnitDef {
  id: string;
  label: string;
  /** How many base units one of this unit is. */
  toBase: number;
}

export interface ConverterDef {
  id: string;
  label: string;
  baseLabel: string;
  units: UnitDef[];
}

function def(id: string, label: string, baseLabel: string, units: Array<[string, string, number]>): ConverterDef {
  return { id, label, baseLabel, units: units.map(([uid, ulabel, toBase]) => ({ id: uid, label: ulabel, toBase })) };
}

export const LENGTH: ConverterDef = def('length', 'Length', 'metre', [
  ['mm', 'Millimetre (mm)', 0.001],
  ['cm', 'Centimetre (cm)', 0.01],
  ['m', 'Metre (m)', 1],
  ['km', 'Kilometre (km)', 1000],
  ['in', 'Inch (in)', 0.0254],
  ['ft', 'Foot (ft)', 0.3048],
  ['yd', 'Yard (yd)', 0.9144],
  ['mi', 'Mile (mi)', 1609.344],
]);

export const WEIGHT: ConverterDef = def('weight', 'Weight', 'kilogram', [
  ['mg', 'Milligram (mg)', 0.000001],
  ['g', 'Gram (g)', 0.001],
  ['kg', 'Kilogram (kg)', 1],
  ['t', 'Tonne (t)', 1000],
  ['oz', 'Ounce (oz)', 0.028349523125],
  ['lb', 'Pound (lb)', 0.45359237],
  ['st', 'Stone (st)', 6.35029318],
]);

export const SPEED: ConverterDef = def('speed', 'Speed', 'metre/second', [
  ['ms', 'Metres/second (m/s)', 1],
  ['kmh', 'Kilometres/hour (km/h)', 1 / 3.6],
  ['mph', 'Miles/hour (mph)', 0.44704],
  ['kn', 'Knots (kn)', 0.5144444444444445],
]);

export const AREA: ConverterDef = def('area', 'Area', 'square metre', [
  ['sqm', 'Square metre (m²)', 1],
  ['sqkm', 'Square kilometre (km²)', 1_000_000],
  ['sqft', 'Square foot (ft²)', 0.09290304],
  ['sqyd', 'Square yard (yd²)', 0.83612736],
  ['ha', 'Hectare (ha)', 10_000],
  ['acre', 'Acre', 4046.8564224],
  ['kanal', 'Kanal', 505.8570528],
  ['marla', 'Marla', 25.29285264],
]);

export const VOLUME: ConverterDef = def('volume', 'Volume', 'litre', [
  ['ml', 'Millilitre (ml)', 0.001],
  ['l', 'Litre (L)', 1],
  ['m3', 'Cubic metre (m³)', 1000],
  ['ft3', 'Cubic foot (ft³)', 28.316846592],
  ['gal_us', 'US gallon', 3.785411784],
  ['gal_uk', 'Imperial gallon (UK)', 4.54609],
]);

export const CONVERTERS: Record<string, ConverterDef> = {
  length: LENGTH,
  weight: WEIGHT,
  speed: SPEED,
  area: AREA,
  volume: VOLUME,
};

/** Convert `value` from unit `from` to unit `to` within one converter. */
export function convertUnits(converter: ConverterDef, value: number, from: string, to: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('value must be a finite number.');
  }
  const fromUnit = converter.units.find((u) => u.id === from);
  const toUnit = converter.units.find((u) => u.id === to);
  if (!fromUnit) throw new Error(`Unknown unit "${from}" for ${converter.label}.`);
  if (!toUnit) throw new Error(`Unknown unit "${to}" for ${converter.label}.`);
  const base = value * fromUnit.toBase;
  const out = base / toUnit.toBase;
  return Number(out.toPrecision(12));
}

/** Convert to every unit of the converter at once (for the panel table). */
export function convertToAll(converter: ConverterDef, value: number, from: string): Array<{ unit: UnitDef; value: number }> {
  return converter.units.map((u) => ({ unit: u, value: convertUnits(converter, value, from, u.id) }));
}

// ---------------------------------------------------------------------------
// #39 Temperature — not a linear factor, so handled separately.
// ---------------------------------------------------------------------------

export type TemperatureUnit = 'c' | 'f' | 'k';

export const TEMPERATURE_LABELS: Record<TemperatureUnit, string> = {
  c: 'Celsius (°C)',
  f: 'Fahrenheit (°F)',
  k: 'Kelvin (K)',
};

export function convertTemperature(value: number, from: TemperatureUnit, to: TemperatureUnit): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('value must be a finite number.');
  }
  if (!TEMPERATURE_LABELS[from] || !TEMPERATURE_LABELS[to]) {
    throw new Error('Temperature unit must be c, f or k.');
  }
  let celsius: number;
  if (from === 'c') celsius = value;
  else if (from === 'f') celsius = ((value - 32) * 5) / 9;
  else celsius = value - 273.15;
  if (celsius < -273.15) throw new Error('Temperature cannot be below absolute zero (-273.15 °C).');
  if (to === 'c') return Number(celsius.toPrecision(12));
  if (to === 'f') return Number((((celsius * 9) / 5 + 32) as number).toPrecision(12));
  return Number((celsius + 273.15).toPrecision(12));
}

// ---------------------------------------------------------------------------
// #43 Currency — pure cross-rate maths. Live rates come from the server
// (server/lib/tools-s3-rates.js, same free ExchangeRate-API source as
// the dollar rate). Never invent a rate: no rates → no conversion.
// ---------------------------------------------------------------------------

export interface CurrencyRates {
  base: string;
  rates: Record<string, number>;
  date: string | null;
  source: string;
}

/**
 * Convert `amount` from `from` to `to` using a rates table quoted
 * against `rates.base`. Rates must be positive finite numbers.
 */
export function convertCurrency(
  rates: CurrencyRates,
  amount: number,
  from: string,
  to: string,
): { amount: number; from: string; to: string; rate: number; base: string; date: string | null; source: string } {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
    throw new Error('amount must be a finite number, zero or more.');
  }
  const fromCode = from.trim().toUpperCase();
  const toCode = to.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(fromCode) || !/^[A-Z]{3}$/.test(toCode)) {
    throw new Error('Currency codes must be 3 letters, e.g. USD, PKR, EUR.');
  }
  const base = (rates.base || 'USD').toUpperCase();
  const table: Record<string, number> = { ...rates.rates, [base]: 1 };
  const fromRate = table[fromCode];
  const toRate = table[toCode];
  if (typeof fromRate !== 'number' || !Number.isFinite(fromRate) || fromRate <= 0) {
    throw new Error(`No live rate for ${fromCode} — conversion is unavailable, never guessed.`);
  }
  if (typeof toRate !== 'number' || !Number.isFinite(toRate) || toRate <= 0) {
    throw new Error(`No live rate for ${toCode} — conversion is unavailable, never guessed.`);
  }
  const rate = toRate / fromRate;
  return {
    amount: Number((amount * rate).toPrecision(12)),
    from: fromCode,
    to: toCode,
    rate: Number(rate.toPrecision(12)),
    base,
    date: rates.date ?? null,
    source: rates.source,
  };
}
