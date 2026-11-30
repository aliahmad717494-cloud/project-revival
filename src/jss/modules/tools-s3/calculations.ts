// @ts-nocheck
/**
 * Tools §AG Stream 3 — pure calculations (fitness + calculators).
 *
 * Every function here is PURE: no network, no storage, no Date, no
 * randomness. All of them are unit-tested in tests/tools-s3-calculations.test.ts.
 * Nothing is ever invented: each function validates its inputs and
 * throws a plain Error on bad input instead of returning a guessed value.
 *
 * Cross-checks (binding honesty):
 * - EMI uses the EXACT formula of server/lib/finance.js calculateEmi
 *   (EMI = P × r × (1+r)^n / ((1+r)^n − 1), r = annual ÷ 12 ÷ 100);
 *   test vectors are shared with tests/server-s2-finance.test.js.
 * - Income tax has NO pure function here on purpose: tax needs the
 *   admin-entered FBR slabs (server/lib/finance.js calculateTax) and
 *   must never be computed from an assumed slab.
 * - Calorie needs use the Mifflin-St Jeor equation (the standard
 *   clinical formula) with activity multipliers; the result is an
 *   estimate and is labelled as such by callers.
 */

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function posNum(value: unknown, name: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number.`);
  return n;
}

function nonNegNum(value: unknown, name: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be zero or more.`);
  return n;
}

// ---------------------------------------------------------------------------
// #19 Calorie Calculator — Mifflin-St Jeor BMR + activity multiplier
// ---------------------------------------------------------------------------

export type Sex = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: 'Sedentary (little or no exercise)',
  light: 'Lightly active (1–3 days/week)',
  moderate: 'Moderately active (3–5 days/week)',
  active: 'Very active (6–7 days/week)',
  very_active: 'Extra active (physical job / twice a day)',
};

export interface CalorieInput {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  ageYears: number;
  activity: ActivityLevel;
}

export interface CalorieResult {
  bmrKcal: number;
  maintenanceKcal: number;
  activity: ActivityLevel;
  activityMultiplier: number;
  /** Honest-limit label: BMR is a formula estimate, not a measurement. */
  note: string;
}

export function calculateCalories(input: CalorieInput): CalorieResult {
  if (input.sex !== 'male' && input.sex !== 'female') {
    throw new Error('sex must be "male" or "female".');
  }
  const weightKg = posNum(input.weightKg, 'weightKg');
  const heightCm = posNum(input.heightCm, 'heightCm');
  const ageYears = posNum(input.ageYears, 'ageYears');
  if (ageYears > 120) throw new Error('ageYears must be 120 or less.');
  if (weightKg > 500 || heightCm > 300) throw new Error('weight or height is out of range.');
  if (!Object.prototype.hasOwnProperty.call(ACTIVITY_MULTIPLIERS, input.activity)) {
    throw new Error('activity must be one of: sedentary, light, moderate, active, very_active.');
  }
  const mult = ACTIVITY_MULTIPLIERS[input.activity];
  const bmr =
    input.sex === 'male'
      ? 10 * weightKg + 6.25 * heightCm - 5 * ageYears + 5
      : 10 * weightKg + 6.25 * heightCm - 5 * ageYears - 161;
  return {
    bmrKcal: Math.round(bmr),
    maintenanceKcal: Math.round(bmr * mult),
    activity: input.activity,
    activityMultiplier: mult,
    note: 'Estimate from the Mifflin-St Jeor equation — not a medical measurement. For a personal plan, ask a doctor or dietitian.',
  };
}

// ---------------------------------------------------------------------------
// #20 BMI Calculator
// ---------------------------------------------------------------------------

export type BmiCategory = 'underweight' | 'normal' | 'overweight' | 'obese';

export interface BmiResult {
  bmi: number;
  category: BmiCategory;
  categoryLabel: string;
  healthyWeightRangeKg: { min: number; max: number };
}

export function calculateBmi(input: { weightKg: number; heightCm: number }): BmiResult {
  const weightKg = posNum(input.weightKg, 'weightKg');
  const heightCm = posNum(input.heightCm, 'heightCm');
  if (weightKg > 500 || heightCm > 300) throw new Error('weight or height is out of range.');
  const heightM = heightCm / 100;
  const bmi = round2(weightKg / (heightM * heightM));
  const category: BmiCategory =
    bmi < 18.5 ? 'underweight' : bmi < 25 ? 'normal' : bmi < 30 ? 'overweight' : 'obese';
  const categoryLabel =
    category === 'underweight'
      ? 'Underweight'
      : category === 'normal'
        ? 'Normal weight'
        : category === 'overweight'
          ? 'Overweight'
          : 'Obese';
  return {
    bmi,
    category,
    categoryLabel,
    healthyWeightRangeKg: { min: round2(18.5 * heightM * heightM), max: round2(24.9 * heightM * heightM) },
  };
}

// ---------------------------------------------------------------------------
// #21 Water Intake — 35 ml per kg body weight + exercise top-up
// ---------------------------------------------------------------------------

export interface WaterResult {
  mlPerDay: number;
  glassesPerDay: number;
  /** A 250 ml glass. */
  note: string;
}

export function calculateWaterIntake(input: {
  weightKg: number;
  exerciseMinutes?: number;
}): WaterResult {
  const weightKg = posNum(input.weightKg, 'weightKg');
  if (weightKg > 500) throw new Error('weight is out of range.');
  const exerciseMinutes = input.exerciseMinutes === undefined ? 0 : nonNegNum(input.exerciseMinutes, 'exerciseMinutes');
  if (exerciseMinutes > 1440) throw new Error('exerciseMinutes cannot exceed 1440.');
  // 35 ml/kg baseline + 500 ml per 30 minutes of exercise (standard guidance).
  const ml = Math.round(weightKg * 35 + (exerciseMinutes / 30) * 500);
  return {
    mlPerDay: ml,
    glassesPerDay: Math.round((ml / 250) * 10) / 10,
    note: 'General guidance (35 ml per kg + 500 ml per 30 min exercise). Hot weather, illness or a doctor’s advice can change it — this is not medical advice.',
  };
}

// ---------------------------------------------------------------------------
// #26 Pace Calculator — min/km and km/h from distance + time
// ---------------------------------------------------------------------------

export interface PaceResult {
  paceMinPerKm: number;
  paceText: string;
  speedKmh: number;
}

export function calculatePace(input: {
  distanceKm: number;
  minutes: number;
  seconds?: number;
}): PaceResult {
  const distanceKm = posNum(input.distanceKm, 'distanceKm');
  const minutes = nonNegNum(input.minutes, 'minutes');
  const seconds = input.seconds === undefined ? 0 : nonNegNum(input.seconds, 'seconds');
  if (seconds >= 60) throw new Error('seconds must be less than 60.');
  const totalMinutes = minutes + seconds / 60;
  if (totalMinutes <= 0) throw new Error('time must be greater than zero.');
  const pace = totalMinutes / distanceKm;
  const paceMin = Math.floor(pace);
  const paceSec = Math.round((pace - paceMin) * 60);
  const paceText =
    paceSec === 60
      ? `${paceMin + 1}:00 min/km`
      : `${paceMin}:${String(paceSec).padStart(2, '0')} min/km`;
  return { paceMinPerKm: round2(pace), paceText, speedKmh: round2(distanceKm / (totalMinutes / 60)) };
}

/** Pace for a target time: "I want to run 5 km in 25 minutes". */
export function paceForTarget(input: { distanceKm: number; minutes: number; seconds?: number }): PaceResult {
  return calculatePace(input);
}

// ---------------------------------------------------------------------------
// #29 Percentage Calculator
// ---------------------------------------------------------------------------

export function percentageOf(percent: number, value: number): number {
  if (!isFiniteNumber(percent) || !isFiniteNumber(value)) {
    throw new Error('percent and value must be numbers.');
  }
  return round2((percent / 100) * value);
}

export function whatPercent(part: number, whole: number): number {
  if (!isFiniteNumber(part) || !isFiniteNumber(whole)) {
    throw new Error('part and whole must be numbers.');
  }
  if (whole === 0) throw new Error('whole cannot be zero.');
  return round2((part / whole) * 100);
}

export function percentChange(from: number, to: number): number {
  if (!isFiniteNumber(from) || !isFiniteNumber(to)) {
    throw new Error('from and to must be numbers.');
  }
  if (from === 0) throw new Error('from cannot be zero for a percent change.');
  return round2(((to - from) / Math.abs(from)) * 100);
}

/**
 * #29 Percentage Calculator, mode 3 — % DIFFERENCE (Stage C5, Part F F1).
 * A different formula from % change: the difference relative to the
 * AVERAGE of the two values, so it is symmetric (|a−b| / ((a+b)/2) × 100).
 * Both values zero → denominator 0 → error (no difference can be defined).
 * Negative inputs are allowed (the average is taken on the signed values);
 * when the two values are exact opposites the average is 0 → error.
 */
export function percentDifference(a: number, b: number): number {
  if (!isFiniteNumber(a) || !isFiniteNumber(b)) {
    throw new Error('a and b must be numbers.');
  }
  const avg = (a + b) / 2;
  if (avg === 0) throw new Error('the average of a and b cannot be zero for a percent difference.');
  return round2((Math.abs(a - b) / Math.abs(avg)) * 100);
}

// ---------------------------------------------------------------------------
// #30 EMI Calculator — same formula as server/lib/finance.js calculateEmi
// ---------------------------------------------------------------------------

export interface EmiResult {
  principal: number;
  annualRate: number;
  months: number;
  monthlyPayment: number;
  totalPayment: number;
  totalInterest: number;
  formula: string;
}

export function calculateEmi(input: {
  principal: number;
  annualRate: number;
  months: number;
}): EmiResult {
  const P = posNum(input.principal, 'principal');
  const annual = nonNegNum(input.annualRate, 'annualRate');
  const n = typeof input.months === 'number' ? input.months : Number(input.months);
  if (!Number.isInteger(n) || n <= 0 || n > 600) {
    throw new Error('months must be a whole number from 1 to 600.');
  }
  const r = annual / 12 / 100;
  let emi: number;
  if (r === 0) emi = P / n;
  else {
    const pow = (1 + r) ** n;
    emi = (P * r * pow) / (pow - 1);
  }
  emi = round2(emi);
  const totalPayment = round2(emi * n);
  return {
    principal: P,
    annualRate: annual,
    months: n,
    monthlyPayment: emi,
    totalPayment,
    totalInterest: round2(totalPayment - P),
    formula: 'EMI = P × r × (1+r)^n / ((1+r)^n − 1), where r = annual rate ÷ 12 ÷ 100',
  };
}

// ---------------------------------------------------------------------------
// #31 Interest Calculator — simple + compound
// ---------------------------------------------------------------------------

export interface SimpleInterestResult {
  principal: number;
  annualRate: number;
  years: number;
  interest: number;
  total: number;
}

export function calculateSimpleInterest(input: {
  principal: number;
  annualRate: number;
  years: number;
}): SimpleInterestResult {
  const P = posNum(input.principal, 'principal');
  const rate = nonNegNum(input.annualRate, 'annualRate');
  const years = nonNegNum(input.years, 'years');
  if (years > 100) throw new Error('years must be 100 or less.');
  const interest = round2((P * rate * years) / 100);
  return { principal: P, annualRate: rate, years, interest, total: round2(P + interest) };
}

export interface CompoundInterestResult {
  principal: number;
  annualRate: number;
  years: number;
  compoundsPerYear: number;
  interest: number;
  total: number;
}

export function calculateCompoundInterest(input: {
  principal: number;
  annualRate: number;
  years: number;
  compoundsPerYear?: number;
}): CompoundInterestResult {
  const P = posNum(input.principal, 'principal');
  const rate = nonNegNum(input.annualRate, 'annualRate');
  const years = nonNegNum(input.years, 'years');
  if (years > 100) throw new Error('years must be 100 or less.');
  const n = input.compoundsPerYear === undefined ? 1 : input.compoundsPerYear;
  if (!Number.isInteger(n) || n < 1 || n > 365) {
    throw new Error('compoundsPerYear must be a whole number from 1 to 365.');
  }
  const total = round2(P * (1 + rate / 100 / n) ** (n * years));
  return { principal: P, annualRate: rate, years, compoundsPerYear: n, interest: round2(total - P), total };
}

// ---------------------------------------------------------------------------
// #32 Profit & Loss Calculator
// ---------------------------------------------------------------------------

export interface ProfitLossResult {
  costPrice: number;
  sellingPrice: number;
  amount: number;
  kind: 'profit' | 'loss' | 'break-even';
  marginPct: number;
  markupPct: number;
}

export function calculateProfitLoss(input: { costPrice: number; sellingPrice: number }): ProfitLossResult {
  const cost = posNum(input.costPrice, 'costPrice');
  const sell = nonNegNum(input.sellingPrice, 'sellingPrice');
  const diff = round2(sell - cost);
  const kind: ProfitLossResult['kind'] = diff > 0 ? 'profit' : diff < 0 ? 'loss' : 'break-even';
  return {
    costPrice: cost,
    sellingPrice: sell,
    amount: Math.abs(diff),
    kind,
    marginPct: sell === 0 ? 0 : round2((diff / sell) * 100),
    markupPct: round2((diff / cost) * 100),
  };
}

// ---------------------------------------------------------------------------
// #33b GST Calculator — user-entered rate, add or remove GST
// ---------------------------------------------------------------------------

export interface GstResult {
  amount: number;
  ratePct: number;
  mode: 'add' | 'remove';
  gstAmount: number;
  netAmount: number;
  grossAmount: number;
}

export function calculateGst(input: {
  amount: number;
  ratePct: number;
  mode: 'add' | 'remove';
}): GstResult {
  const amount = nonNegNum(input.amount, 'amount');
  const rate = nonNegNum(input.ratePct, 'ratePct');
  if (rate > 100) throw new Error('ratePct must be 100 or less.');
  if (input.mode !== 'add' && input.mode !== 'remove') {
    throw new Error('mode must be "add" (GST on top) or "remove" (price already includes GST).');
  }
  if (input.mode === 'add') {
    const gstAmount = round2((amount * rate) / 100);
    return { amount, ratePct: rate, mode: 'add', gstAmount, netAmount: amount, grossAmount: round2(amount + gstAmount) };
  }
  const netAmount = round2(amount / (1 + rate / 100));
  return { amount, ratePct: rate, mode: 'remove', gstAmount: round2(amount - netAmount), netAmount, grossAmount: amount };
}

// ---------------------------------------------------------------------------
// #34 Split Bill Calculator
// ---------------------------------------------------------------------------

export interface SplitBillResult {
  total: number;
  people: number;
  tipPct: number;
  tipAmount: number;
  grandTotal: number;
  perPerson: number;
}

export function splitBill(input: { total: number; people: number; tipPct?: number }): SplitBillResult {
  const total = nonNegNum(input.total, 'total');
  const people = input.people;
  if (!Number.isInteger(people) || people < 1 || people > 1000) {
    throw new Error('people must be a whole number from 1 to 1000.');
  }
  const tipPct = input.tipPct === undefined ? 0 : nonNegNum(input.tipPct, 'tipPct');
  if (tipPct > 100) throw new Error('tipPct must be 100 or less.');
  const tipAmount = round2((total * tipPct) / 100);
  const grandTotal = round2(total + tipAmount);
  return { total, people, tipPct, tipAmount, grandTotal, perPerson: round2(grandTotal / people) };
}

// ---------------------------------------------------------------------------
// #35 Unit Price Calculator
// ---------------------------------------------------------------------------

export interface UnitPriceResult {
  price: number;
  quantity: number;
  unit: string;
  pricePerUnit: number;
}

/** Price per single unit — compare two results to find the cheaper buy. */
export function unitPrice(input: { price: number; quantity: number; unit?: string }): UnitPriceResult {
  const price = nonNegNum(input.price, 'price');
  const quantity = posNum(input.quantity, 'quantity');
  const unit = typeof input.unit === 'string' && input.unit.trim() ? input.unit.trim().slice(0, 20) : 'unit';
  return { price, quantity, unit, pricePerUnit: round2(price / quantity) };
}

/** Which of two packs is cheaper per unit. Returns 'a' | 'b' | 'tie'. */
export function cheaperPack(
  a: { price: number; quantity: number },
  b: { price: number; quantity: number },
): 'a' | 'b' | 'tie' {
  const pa = unitPrice(a).pricePerUnit;
  const pb = unitPrice(b).pricePerUnit;
  if (pa === pb) return 'tie';
  return pa < pb ? 'a' : 'b';
}

// ---------------------------------------------------------------------------
// #36 Discount Calculator
// ---------------------------------------------------------------------------

export interface DiscountResult {
  originalPrice: number;
  discountPct: number;
  discountAmount: number;
  finalPrice: number;
}

export function calculateDiscount(input: { price: number; discountPct: number }): DiscountResult {
  const price = nonNegNum(input.price, 'price');
  const pct = nonNegNum(input.discountPct, 'discountPct');
  if (pct > 100) throw new Error('discountPct must be 100 or less.');
  const discountAmount = round2((price * pct) / 100);
  return { originalPrice: price, discountPct: pct, discountAmount, finalPrice: round2(price - discountAmount) };
}

/** Original price from a discounted price ("after 20% off it costs 800"). */
export function priceBeforeDiscount(input: { finalPrice: number; discountPct: number }): number {
  const finalPrice = nonNegNum(input.finalPrice, 'finalPrice');
  const pct = nonNegNum(input.discountPct, 'discountPct');
  if (pct >= 100) throw new Error('discountPct must be less than 100 to recover the original price.');
  return round2(finalPrice / (1 - pct / 100));
}
