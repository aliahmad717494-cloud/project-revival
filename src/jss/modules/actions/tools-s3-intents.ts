// @ts-nocheck
/**
 * Tools §AG Stream 3 — voice intents (#19–#43).
 *
 * COORDINATOR WIRING (shared-file contract — this file is NOT the parser):
 * 1. Add each `kind` below to the ParsedCommand union in
 *    src/modules/command-engine/parser.ts with the documented slot shape.
 * 2. In parseCommand(), call `matchToolIntent(text)` BEFORE the
 *    `unknown` fallback and return its result (it returns a
 *    ParsedCommand-shaped object, or null).
 * 3. Register the actions from tools-s3-registry.ts in registry.ts.
 * 4. Merge tools-s3-strings.ts into replies.ts.
 *
 * Numbers in voice: Latin digits are read directly. Common number
 * words in English / Roman Urdu / Urdu script (one–twenty, tens,
 * aik/do/teen/…, sau/hundred) are converted to digits first, so
 * "BMI sattar kilo aik sau sattar cm" parses as 70 kg / 170 cm.
 * Height may be given as feet+inches ("5 foot 6 inch") and is
 * converted to cm. Anything the matcher cannot parse returns null —
 * never a guessed tool call.
 */

export type ToolS3Kind =
  | 'tool_bmi'
  | 'tool_calorie'
  | 'tool_water'
  | 'tool_heart_rate'
  | 'tool_workout'
  | 'tool_exercise'
  | 'tool_sleep'
  | 'tool_pace'
  | 'tool_measurements'
  | 'tool_scientific'
  | 'tool_percentage'
  | 'tool_emi'
  | 'tool_interest'
  | 'tool_profit_loss'
  | 'tool_gst'
  | 'tool_tax'
  | 'tool_split_bill'
  | 'tool_unit_price'
  | 'tool_discount'
  | 'tool_convert_length'
  | 'tool_convert_weight'
  | 'tool_convert_temperature'
  | 'tool_convert_speed'
  | 'tool_convert_area'
  | 'tool_convert_volume'
  | 'tool_currency';

export interface ToolS3IntentDef {
  kind: ToolS3Kind;
  /** Slot order for the numbers matchToolIntent extracts (positional). */
  slots: string;
  patterns: { en: string[]; ur: string[]; roman: string[] };
}

export const TOOLS_S3_INTENTS: ToolS3IntentDef[] = [
  {
    kind: 'tool_bmi',
    slots: '{ weightKg?: number, heightCm?: number } — height may come as feet+inches, converted to cm',
    patterns: {
      en: ['bmi', 'body mass index'],
      ur: ['بی ایم آئی', 'بی ایم آئ'],
      roman: ['bmi', 'bmi nikalo', 'bmi batao', 'mera bmi'],
    },
  },
  {
    kind: 'tool_calorie',
    slots: '{ weightKg?: number, heightCm?: number, ageYears?: number, sex?: "male"|"female", activity?: ActivityLevel }',
    patterns: {
      en: ['calorie', 'calories', 'daily calorie'],
      ur: ['کیلوری', 'کیلوریز'],
      roman: ['calorie', 'calories', 'calorie nikalo', 'rozana calorie'],
    },
  },
  {
    kind: 'tool_water',
    slots: '{ action: "target"|"log"|"today", ml?: number, weightKg?: number } — "piya/log" → log, "kitna/today" → today, else target',
    patterns: {
      en: ['water intake', 'water target', 'how much water', 'water log'],
      ur: ['پانی', 'پانی کتنا'],
      roman: ['paani', 'pani', 'paani kitna', 'paani target', 'paani piya'],
    },
  },
  {
    kind: 'tool_heart_rate',
    slots: '{ bpm?: number } — bare ask → honest unavailable (no sensor); a stated number is logged ONLY as a reading you took on your own watch',
    patterns: {
      en: ['heart rate', 'pulse rate', 'heartbeat'],
      ur: ['دل کی دھڑکن', 'نبض'],
      roman: ['heart rate', 'dil ki dharkan', 'nabz', 'pulse'],
    },
  },
  {
    kind: 'tool_workout',
    slots: '{ exercise?: string, sets?: number, repsPerSet?: number, restSeconds?: number }',
    patterns: {
      en: ['workout timer', 'workout plan', 'sets and rest'],
      ur: ['ورک آؤٹ', 'ورزش'],
      roman: ['workout', 'workout timer', 'workout plan', 'war-zish'],
    },
  },
  {
    kind: 'tool_exercise',
    slots: '{ exercise?: string, reps?: number } — exercise: push-up/pushup, squat, sit-up, jumping jack, plank',
    patterns: {
      en: ['push-up', 'pushup', 'push up', 'squat', 'sit-up', 'sit up', 'count exercise', 'jumping jack'],
      ur: ['پش اپ', 'اسکواٹ', 'بیٹھک'],
      roman: ['pushup', 'push-up', 'push up', 'squat', 'situp', 'sit-up', 'baithak'],
    },
  },
  {
    kind: 'tool_sleep',
    slots: '{ action: "log"|"today", hours?: number } — "soya/slept + hours" → log, "kitni neend" → today',
    patterns: {
      en: ['sleep log', 'how much did i sleep', 'sleep tracker', 'hours slept'],
      ur: ['نیند', 'کتنی نیند'],
      roman: ['neend', 'neend kitni', 'sleep', 'soya', 'kitne ghante soya'],
    },
  },
  {
    kind: 'tool_pace',
    slots: '{ distanceKm?: number, minutes?: number, seconds?: number }',
    patterns: {
      en: ['pace', 'running pace', 'min per km'],
      ur: ['پیس', 'رفتار'],
      roman: ['pace', 'pace nikalo', 'running pace', 'min per km'],
    },
  },
  {
    kind: 'tool_measurements',
    slots: '{ part?: string, valueCm?: number } — part: waist, chest, arm, hip, thigh, neck',
    patterns: {
      en: ['body measurement', 'measure waist', 'measure chest', 'log measurement'],
      ur: ['جسمانی پیمائش', 'کمر ناپ'],
      roman: ['measurement', 'kamar', 'waist', 'chest', 'naap'],
    },
  },
  {
    kind: 'tool_scientific',
    slots: '{ expression?: string } — raw maths after the trigger word',
    patterns: {
      en: ['calculate', 'calculator', 'what is'],
      ur: ['حساب', 'کیلکولیٹر'],
      roman: ['calculate', 'calculator', 'hisaab', 'kitna hota hai'],
    },
  },
  {
    kind: 'tool_emi',
    slots: '{ principal?: number, annualRate?: number, months?: number }',
    patterns: {
      en: ['emi', 'loan emi', 'monthly installment'],
      ur: ['ای ایم آئی', 'قسط'],
      roman: ['emi', 'emi nikalo', 'qist', 'loan ki qist'],
    },
  },
  {
    kind: 'tool_interest',
    slots: '{ mode: "simple"|"compound", principal?: number, annualRate?: number, years?: number }',
    patterns: {
      en: ['interest', 'simple interest', 'compound interest'],
      ur: ['سود', 'منافع'],
      roman: ['interest', 'sood', 'munafa', 'simple interest', 'compound interest'],
    },
  },
  {
    kind: 'tool_profit_loss',
    slots: '{ costPrice?: number, sellingPrice?: number }',
    patterns: {
      en: ['profit', 'profit and loss', 'loss calculator'],
      ur: ['نفع نقصان', 'منافع'],
      roman: ['profit', 'nafa', 'nuqsan', 'profit loss', 'nafa nuqsan'],
    },
  },
  {
    kind: 'tool_gst',
    slots: '{ mode: "add"|"remove", amount?: number, ratePct?: number }',
    patterns: {
      en: ['gst', 'sales tax'],
      ur: ['جی ایس ٹی', 'سیلز ٹیکس'],
      roman: ['gst', 'sales tax', 'gst nikalo'],
    },
  },
  {
    kind: 'tool_tax',
    slots: '{ income?: number, year?: number } — income tax via admin-entered slabs; no slabs → honest 503 message',
    patterns: {
      en: ['income tax', 'tax calculator', 'how much tax'],
      ur: ['انکم ٹیکس', 'ٹیکس'],
      roman: ['income tax', 'tax', 'tax nikalo', 'kitna tax'],
    },
  },
  {
    kind: 'tool_split_bill',
    slots: '{ total?: number, people?: number, tipPct?: number }',
    patterns: {
      en: ['split bill', 'split the bill', 'divide bill'],
      ur: ['بل تقسیم'],
      roman: ['bill split', 'split bill', 'bill taqseem', 'bill divide'],
    },
  },
  {
    kind: 'tool_unit_price',
    slots: '{ price?: number, quantity?: number }',
    patterns: {
      en: ['unit price', 'price per unit'],
      ur: ['فی یونٹ قیمت'],
      roman: ['unit price', 'fee unit', 'per unit price'],
    },
  },
  {
    kind: 'tool_discount',
    slots: '{ price?: number, discountPct?: number }',
    patterns: {
      en: ['discount', 'discounted price'],
      ur: ['رعایت', 'ڈسکاؤنٹ'],
      roman: ['discount', 'discount nikalo', 'riayat'],
    },
  },
  {
    kind: 'tool_percentage',
    slots: '{ mode: "of"|"what"|"change", a?: number, b?: number }',
    patterns: {
      en: ['percent', 'percentage'],
      ur: ['فیصد'],
      roman: ['percent', 'percentage', 'feesad', 'fisad'],
    },
  },
  {
    kind: 'tool_convert_length',
    slots: '{ value?: number, from?: string, to?: string }',
    patterns: {
      en: ['convert length', 'metre to', 'meter to', 'feet to', 'km to', 'cm to'],
      ur: ['لمبائی'],
      roman: ['length convert', 'metre', 'meter', 'feet', 'kilometre'],
    },
  },
  {
    kind: 'tool_convert_weight',
    slots: '{ value?: number, from?: string, to?: string }',
    patterns: {
      en: ['convert weight', 'kg to', 'pounds to', 'gram to'],
      ur: ['وزن'],
      roman: ['weight convert', 'kg to', 'pound', 'gram'],
    },
  },
  {
    kind: 'tool_convert_temperature',
    slots: '{ value?: number, from?: string, to?: string }',
    patterns: {
      en: ['convert temperature', 'celsius to', 'fahrenheit to', 'c to f'],
      ur: ['درجہ حرارت'],
      roman: ['temperature', 'celsius', 'fahrenheit', 'darja hararat'],
    },
  },
  {
    kind: 'tool_convert_speed',
    slots: '{ value?: number, from?: string, to?: string }',
    patterns: {
      en: ['convert speed', 'km/h to', 'mph to', 'kmph'],
      ur: ['رفتار'],
      roman: ['speed convert', 'km/h', 'kmph', 'mph'],
    },
  },
  {
    kind: 'tool_convert_area',
    slots: '{ value?: number, from?: string, to?: string } — includes kanal, marla, acre',
    patterns: {
      en: ['convert area', 'kanal to', 'marla to', 'acre to', 'square feet to'],
      ur: ['رقبہ', 'کنال', 'مرلہ'],
      roman: ['area convert', 'kanal', 'marla', 'acre', 'raqba'],
    },
  },
  {
    kind: 'tool_convert_volume',
    slots: '{ value?: number, from?: string, to?: string }',
    patterns: {
      en: ['convert volume', 'litre to', 'liter to', 'gallon to', 'ml to'],
      ur: ['حجم'],
      roman: ['volume convert', 'litre', 'liter', 'gallon'],
    },
  },
  {
    kind: 'tool_currency',
    slots: '{ amount?: number, from?: string, to?: string } — live rates, same free ExchangeRate-API source as the dollar rate',
    patterns: {
      en: ['convert currency', 'currency converter', 'dollars to rupees', 'usd to pkr', 'exchange rate'],
      ur: ['کرنسی', 'ڈالر'],
      roman: ['currency', 'currency convert', 'dollar', 'usd to pkr', 'rupees'],
    },
  },
];

// ---------------------------------------------------------------------------
// Number-word conversion (EN / Roman Urdu / Urdu script) + matching.
// ---------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  aik: 1, ek: 1, do: 2, teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5, chay: 6, chhe: 6,
  saat: 7, aath: 8, nau: 9, nauu: 9, das: 10, dus: 10, bees: 20, tees: 30, chalees: 40,
  pachaas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100,
  'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5, 'چھ': 6, 'سات': 7, 'آٹھ': 8,
  'نو': 9, 'دس': 10, 'بیس': 20, 'تیس': 30, 'چالیس': 40, 'پچاس': 50, 'ساٹھ': 60,
  'ستر': 70, 'اسی': 80, 'نوے': 90, 'سو': 100,
};

const URDU_DIGITS: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

/** Normalise a transcript for number extraction: Urdu digits → Latin, number words → digits. */
export function normaliseNumbers(text: string): string {
  let out = text;
  for (const [u, l] of Object.entries(URDU_DIGITS)) out = out.split(u).join(l);
  // Number words: replace whole words only, longest first.
  const words = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length);
  for (const w of words) {
    const re = new RegExp(`(^|[^\\p{L}])${escapeRegExp(w)}(?![\\p{L}])`, 'giu');
    out = out.replace(re, (_m, pre) => `${pre}${NUMBER_WORDS[w]} `);
  }
  // Compose hundred/thousand phrases: "aik sau sattar" → "1 100 70" →
  // "170"; "do hazar" → "2 1000" → "2000". Only a small leading
  // number composes (1–9 before 100, 1–99 before 1000), so plain
  // digit runs such as "70 170" are never merged.
  out = out.replace(/\b(\d+)\s+(100|1000)\b(?:\s+(\d+))?/g, (m, a, mult, rest) => {
    const base = Number(a);
    const multiplier = Number(mult);
    const maxBase = multiplier === 100 ? 9 : 99;
    if (!Number.isInteger(base) || base < 1 || base > maxBase) return m;
    let value = base * multiplier;
    if (rest !== undefined) {
      const r = Number(rest);
      if (!Number.isInteger(r) || r < 1 || r >= multiplier) return m;
      value += r;
    }
    return String(value);
  });
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** All Latin numbers in the text, in order. */
export function extractNumbers(text: string): number[] {
  const norm = normaliseNumbers(text);
  const matches = norm.match(/\d+(?:\.\d+)?/g) ?? [];
  return matches.map((m) => Number(m));
}

/**
 * Height given as feet+inches ("5 foot 6 inch", "5 ft 6") → cm.
 * Returns null when no feet marker is present.
 */
export function extractHeightCm(text: string): number | null {
  const norm = normaliseNumbers(text.toLowerCase());
  const m = norm.match(/(\d+(?:\.\d+)?)\s*(?:ft|foot|feet)\s*(\d+(?:\.\d+)?)?\s*(?:in|inch|inches)?/);
  if (!m) return null;
  const feet = Number(m[1]);
  const inches = m[2] ? Number(m[2]) : 0;
  if (feet < 2 || feet > 9 || inches < 0 || inches >= 12) return null;
  return Math.round((feet * 30.48 + inches * 2.54) * 10) / 10;
}

export interface MatchedToolIntent {
  kind: ToolS3Kind;
  numbers: number[];
  heightCm: number | null;
  /** Text after the trigger phrase (used by the scientific calculator). */
  rest: string;
  raw: string;
}

function findTrigger(text: string, def: ToolS3IntentDef): { trigger: string; index: number } | null {
  const lower = text.toLowerCase();
  const all = [...def.patterns.en, ...def.patterns.ur, ...def.patterns.roman];
  // Longest trigger first so "monthly installment" beats "emi" etc.
  const sorted = [...all].sort((a, b) => b.length - a.length);
  for (const p of sorted) {
    const needle = p.toLowerCase();
    let from = 0;
    for (;;) {
      const idx = lower.indexOf(needle, from);
      if (idx < 0) break;
      // Word-boundary guard: a trigger must not fire inside a longer
      // word — 'emi' must not match "remind", 'pace' must not match
      // "space", 'tax' must not match "taxi". (§AG merge fix.)
      // A trailing plural 's' is allowed ("push-ups" is tool_exercise,
      // "taxes" is tool_tax).
      const first = needle[0];
      const last = needle[needle.length - 1];
      const before = lower[idx - 1];
      const after = lower[idx + needle.length];
      const afterNext = lower[idx + needle.length + 1];
      const pluralS = after === 's' && (!afterNext || !/\p{L}/u.test(afterNext));
      const startOk = !(first && /\p{L}/u.test(first) && before && /\p{L}/u.test(before));
      const endOk = pluralS || !(last && /\p{L}/u.test(last) && after && /\p{L}/u.test(after));
      if (startOk && endOk) return { trigger: p, index: idx };
      from = idx + 1;
    }
  }
  return null;
}

/**
 * Match a transcript against the §AG Stream-3 tool intents. Returns
 * null when nothing matches — never a guessed tool call.
 * NOTE: `tool_scientific` is deliberately last in priority: its
 * "calculate / what is" triggers are generic, so a more specific tool
 * (BMI, EMI, …) must win when both match. It also needs maths: a
 * scientific hit whose text after the trigger has NO digit is
 * skipped, so a general question ("what is the meaning of life")
 * falls through to unknown instead of being claimed as a calculator
 * turn (the scientific action itself refuses a digit-less
 * expression, so claiming it would only steal the turn).
 */
export function matchToolIntent(text: string): MatchedToolIntent | null {
  if (typeof text !== 'string' || !text.trim()) return null;
  const trimmed = text.trim();
  const ordered = [
    ...TOOLS_S3_INTENTS.filter((d) => d.kind !== 'tool_scientific'),
    ...TOOLS_S3_INTENTS.filter((d) => d.kind === 'tool_scientific'),
  ];
  for (const def of ordered) {
    const hit = findTrigger(trimmed, def);
    if (!hit) continue;
    const { trigger, index: idx } = hit;
    const rest = trimmed.slice(idx + trigger.length).trim();
    // A calculator turn needs maths (see the note above): skip a
    // digit-less scientific hit and keep scanning.
    if (def.kind === 'tool_scientific' && !/[0-9]/.test(rest)) continue;
    const heightCm = extractHeightCm(trimmed);
    // Numbers used by actions exclude the feet/inches numbers already
    // folded into heightCm, so "BMI 70 kg 5 foot 6 inch" yields [70].
    let numbers = extractNumbers(trimmed);
    if (heightCm !== null) {
      const norm = normaliseNumbers(trimmed.toLowerCase());
      const hm = norm.match(/(\d+(?:\.\d+)?)\s*(?:ft|foot|feet)\s*(\d+(?:\.\d+)?)?\s*(?:in|inch|inches)?/);
      if (hm) {
        const used = [Number(hm[1]), ...(hm[2] ? [Number(hm[2])] : [])];
        for (const u of used) {
          const at = numbers.indexOf(u);
          if (at >= 0) numbers.splice(at, 1);
        }
      }
    }
    return { kind: def.kind, numbers, heightCm, rest, raw: trimmed };
  }
  return null;
}
