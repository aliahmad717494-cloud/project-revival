// @ts-nocheck
/**
 * Tools §AG Stream 3 — client-side Free-plan gate + local tool store.
 *
 * FREE-PLAN GATE (client-side, for tools with no server call):
 * The server gate (server/lib/free-plan-limits.js) is the authority
 * for server-backed tools (currency, EMI/tax via server, water/sleep
 * logs). A purely client-side tool (converters, calculators) cannot
 * call the server on every tap, so it counts locally with the SAME
 * semantics: 10 uses per feature per UTC day, admin-settable limit
 * when the panel has fetched GET /api/v1/me/free-plan (the effective
 * limit from that response overrides the default 10). Paid users and
 * users with no plan are never counted — the panel only enforces the
 * gate when the /me/free-plan response says isFreePlanUser is true.
 * The local count is a best-effort mirror, never a server record:
 * clearing browser data resets it, and the server-backed tools are
 * still gated server-side. This is documented in docs/TOOLS-100-s3.md.
 *
 * LOCAL STORE: exercise counts, workout sessions and body measurements
 * live in localStorage (device-local, real user-entered data). Voice
 * actions and panels share these helpers so "10 push-ups gin lo"
 * and the panel counter are the same count.
 */

export const FREE_TOOL_DEFAULT_LIMIT = 10;

export function utcDayString(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Storage seam for tests (defaults to real localStorage). */
export interface ToolStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function defaultToolStorage(): ToolStorage | null {
  const s = storage();
  if (!s) return null;
  return {
    getItem: (k) => s.getItem(k),
    setItem: (k, v) => s.setItem(k, v),
    removeItem: (k) => s.removeItem(k),
  };
}

export interface ToolGateResult {
  allowed: boolean;
  used: number;
  remaining: number;
  limit: number;
  day: string;
  /** True when the gate is not enforced at all (paid / no plan / signed out). */
  notEnforced: boolean;
  message: string | null;
}

export function toolGateMessage(featureLabel: string, limit: number): string {
  return (
    `Aap ki aaj ki ${featureLabel} limit khatam ho gayi hai — Free plan par har feature sirf ${limit} dafa/day use ho sakta hai. ` +
    `Zyada ke liye paid plan lein ya admin se limit barhwain, kal phir koshish karein. ` +
    `Your ${featureLabel} daily limit of ${limit} on the Free plan is reached — each feature can be used ${limit} times per day on Free. Upgrade to a paid plan or ask the admin to raise your limit, and try again tomorrow.`
  );
}

/**
 * Check the local daily count for a client-side tool. Pure except for
 * the storage read. `enforce` is false for paid / no-plan / signed-out
 * users (the panel decides that from /api/v1/me/free-plan).
 */
export function checkClientToolGate(
  featureKey: string,
  featureLabel: string,
  opts: { enforce: boolean; limit?: number; now?: Date; store?: ToolStorage | null } = { enforce: false },
): ToolGateResult {
  const limit = opts.limit ?? FREE_TOOL_DEFAULT_LIMIT;
  const day = utcDayString(opts.now ?? new Date());
  if (!opts.enforce) {
    return { allowed: true, used: 0, remaining: limit, limit, day, notEnforced: true, message: null };
  }
  const store = opts.store ?? defaultToolStorage();
  const key = `jss_tool_use_${featureKey}_${day}`;
  const used = store ? Number(store.getItem(key) ?? '0') || 0 : 0;
  const remaining = Math.max(0, limit - used);
  if (used >= limit) {
    return { allowed: false, used, remaining: 0, limit, day, notEnforced: false, message: toolGateMessage(featureLabel, limit) };
  }
  return { allowed: true, used, remaining, limit, day, notEnforced: false, message: null };
}

/** Record one local use AFTER the tool ran. Returns the new count. */
export function recordClientToolUse(
  featureKey: string,
  opts: { now?: Date; store?: ToolStorage | null } = {},
): { used: number; day: string } {
  const day = utcDayString(opts.now ?? new Date());
  const store = opts.store ?? defaultToolStorage();
  const key = `jss_tool_use_${featureKey}_${day}`;
  const used = store ? (Number(store.getItem(key) ?? '0') || 0) + 1 : 1;
  if (store) store.setItem(key, String(used));
  return { used, day };
}

/**
 * Effective per-feature limit from a GET /api/v1/me/free-plan body.
 * Returns null when the body does not carry this feature (caller keeps
 * the default 10). Also reports whether the gate applies at all.
 */
export function freePlanStatusForFeature(
  body: unknown,
  featureKey: string,
): { isFreePlanUser: boolean; effectiveLimit: number | null } {
  if (!body || typeof body !== 'object') return { isFreePlanUser: false, effectiveLimit: null };
  const b = body as Record<string, unknown>;
  const isFree = b.isFreePlanUser === true;
  const features = Array.isArray(b.features) ? b.features : [];
  const row = features.find(
    (f): f is Record<string, unknown> => !!f && typeof f === 'object' && (f as Record<string, unknown>).feature === featureKey,
  );
  const limit =
    row && typeof row.effectiveLimit === 'number' && Number.isFinite(row.effectiveLimit)
      ? row.effectiveLimit
      : null;
  return { isFreePlanUser: isFree, effectiveLimit: limit };
}

export const CLIENT_FREE_FLAG_KEY = 'jss_tool_free_plan_v1';

/**
 * The Free-plan flag the Tools panel writes after fetching
 * GET /api/v1/me/free-plan: { isFree: boolean, limits: { feature: limit } }.
 * Voice actions read it (they have no plan info in ActionContext) so
 * the client-side mirror gate only binds Free users — paid users,
 * users with no plan and signed-out users are never counted. Absent
 * flag = not enforced (matches the server rule that non-Free users
 * pass through). Server-backed tools are still gated server-side
 * where their route enforces it (currency); this mirror is
 * best-effort and never a server record.
 *
 * Stage D: the flag now records the server's verdict in BOTH
 * directions — `useToolGate` writes `{ isFree: false }` too when the
 * server says the user is not on Free. `present` tells a reader
 * whether ANY verdict was ever written: absent still means "no
 * verdict yet". The S6 local gate (tools-s6/gate.ts) needs that
 * distinction — it enforces when the flag is absent (fail closed,
 * as before) and skips counting only on a recorded not-Free verdict.
 */
export function readClientFreeFlag(opts: { store?: ToolStorage | null } = {}): {
  isFree: boolean;
  limits: Record<string, number>;
  /** True when a well-formed flag was stored (either verdict). */
  present: boolean;
} {
  const store = opts.store ?? defaultToolStorage();
  if (!store) return { isFree: false, limits: {}, present: false };
  try {
    const parsed: unknown = JSON.parse(store.getItem(CLIENT_FREE_FLAG_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return { isFree: false, limits: {}, present: false };
    const p = parsed as Record<string, unknown>;
    const limits: Record<string, number> = {};
    if (p.limits && typeof p.limits === 'object') {
      for (const [k, v] of Object.entries(p.limits as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v)) limits[k] = v;
      }
    }
    return { isFree: p.isFree === true, limits, present: true };
  } catch {
    return { isFree: false, limits: {}, present: false };
  }
}

export function writeClientFreeFlag(
  flag: { isFree: boolean; limits: Record<string, number> },
  opts: { store?: ToolStorage | null } = {},
): void {
  const store = opts.store ?? defaultToolStorage();
  store?.setItem(CLIENT_FREE_FLAG_KEY, JSON.stringify(flag));
}

// ---------------------------------------------------------------------------
// Feature visibility (Stage C1, §1) — the client-side mirror of
// GET /api/v1/features/visible.
//
// The server is the authority: a tool panel blocks only when the
// server's visible list was fetched successfully AND the tool's key
// is a KNOWN registry key (present in `registryKeys`) AND absent
// from the visible list. A key the registry never had is never
// blocked by absence (fail open — the server still gates every
// server-backed tool). A failed fetch (401 / offline / 404) also
// fails open: the panel behaves exactly as before, and the server
// remains the enforcement point. The snapshot is cached per session
// (same best-effort pattern as the free-plan flag above).
// ---------------------------------------------------------------------------

export const CLIENT_VISIBLE_FEATURES_KEY = 'jss_visible_features_v1';

export interface VisibleFeaturesSnapshot {
  /** Keys visible to this user (from GET /api/v1/features/visible). */
  keys: string[];
  /** Full registry key list — what "known" means. */
  registryKeys: string[];
  fetchedAt: number;
  plan?: string | null;
}

export interface FeatureVisibilityCheck {
  /** True when the key is a managed registry key. */
  known: boolean;
  /** True when the server lists the key as visible to this user. */
  visible: boolean;
  /** True when the panel must block the tool (known AND not visible). */
  blocked: boolean;
  reason: 'visible' | 'hidden' | 'unknown_feature' | 'not_fetched';
}

export function resolveFeatureVisibility(
  featureKey: string,
  snapshot: VisibleFeaturesSnapshot | null,
): FeatureVisibilityCheck {
  if (!snapshot) return { known: false, visible: true, blocked: false, reason: 'not_fetched' };
  const known = snapshot.registryKeys.includes(featureKey);
  if (!known) return { known: false, visible: true, blocked: false, reason: 'unknown_feature' };
  const visible = snapshot.keys.includes(featureKey);
  return { known: true, visible, blocked: !visible, reason: visible ? 'visible' : 'hidden' };
}

export function featureVisibilityMessage(featureLabel: string): string {
  return (
    `${featureLabel} abhi aap ke liye available nahi hai — admin ne is feature ko band kar diya hai ya ye aap ke plan par nahi hai. ` +
    `Isay chalu karne ke liye admin se kahain. ` +
    `${featureLabel} is not available for you right now — the admin switched this feature off or it is not included in your plan. Please ask the admin to enable it.`
  );
}

export function readVisibleFeatures(opts: { store?: ToolStorage | null } = {}): VisibleFeaturesSnapshot | null {
  const store = opts.store ?? defaultToolStorage();
  if (!store) return null;
  try {
    const parsed: unknown = JSON.parse(store.getItem(CLIENT_VISIBLE_FEATURES_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return null;
    const p = parsed as Record<string, unknown>;
    if (!Array.isArray(p.keys) || !Array.isArray(p.registryKeys)) return null;
    return {
      keys: (p.keys as unknown[]).filter((k): k is string => typeof k === 'string'),
      registryKeys: (p.registryKeys as unknown[]).filter((k): k is string => typeof k === 'string'),
      fetchedAt: typeof p.fetchedAt === 'number' ? p.fetchedAt : 0,
      plan: typeof p.plan === 'string' ? p.plan : null,
    };
  } catch {
    return null;
  }
}

export function writeVisibleFeatures(
  snapshot: VisibleFeaturesSnapshot,
  opts: { store?: ToolStorage | null } = {},
): void {
  const store = opts.store ?? defaultToolStorage();
  store?.setItem(CLIENT_VISIBLE_FEATURES_KEY, JSON.stringify(snapshot));
}

// ---------------------------------------------------------------------------
// Local store: exercise counter, workout sessions, body measurements.
// ---------------------------------------------------------------------------

export interface ExerciseCount {
  exercise: string;
  count: number;
  day: string;
  updatedAt: number;
}

export function exerciseCounterKey(exercise: string, day: string): string {
  return `jss_tool_exercise_${exercise.toLowerCase().replace(/[^a-z0-9]+/g, '-')}_${day}`;
}

/** Add `n` reps to today's counter for one exercise. Returns the new total. */
export function addExerciseReps(
  exercise: string,
  n: number,
  opts: { now?: Date; store?: ToolStorage | null } = {},
): ExerciseCount {
  if (!Number.isInteger(n) || n < 1 || n > 10000) {
    throw new Error('Reps must be a whole number from 1 to 10000.');
  }
  const clean = exercise.trim().toLowerCase().slice(0, 40);
  if (!clean) throw new Error('Exercise name is required.');
  const day = utcDayString(opts.now ?? new Date());
  const store = opts.store ?? defaultToolStorage();
  const key = exerciseCounterKey(clean, day);
  const prev = store ? Number(store.getItem(key) ?? '0') || 0 : 0;
  const count = prev + n;
  if (store) store.setItem(key, String(count));
  return { exercise: clean, count, day, updatedAt: Date.now() };
}

export function getExerciseCount(
  exercise: string,
  opts: { now?: Date; store?: ToolStorage | null } = {},
): ExerciseCount {
  const clean = exercise.trim().toLowerCase().slice(0, 40);
  const day = utcDayString(opts.now ?? new Date());
  const store = opts.store ?? defaultToolStorage();
  const count = store ? Number(store.getItem(exerciseCounterKey(clean, day)) ?? '0') || 0 : 0;
  return { exercise: clean, count, day, updatedAt: Date.now() };
}

export function resetExerciseCount(
  exercise: string,
  opts: { now?: Date; store?: ToolStorage | null } = {},
): void {
  const clean = exercise.trim().toLowerCase().slice(0, 40);
  const day = utcDayString(opts.now ?? new Date());
  const store = opts.store ?? defaultToolStorage();
  store?.removeItem(exerciseCounterKey(clean, day));
}

export interface BodyMeasurement {
  id: string;
  date: string;
  part: string;
  valueCm: number;
  note?: string;
}

const MEASUREMENTS_KEY = 'jss_tool_measurements_v1';

/** Body measurements are user-entered, device-local, newest first. */
export function listBodyMeasurements(opts: { store?: ToolStorage | null } = {}): BodyMeasurement[] {
  const store = opts.store ?? defaultToolStorage();
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(MEASUREMENTS_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is BodyMeasurement =>
        !!m && typeof m === 'object' && typeof (m as BodyMeasurement).part === 'string' && typeof (m as BodyMeasurement).valueCm === 'number',
    );
  } catch {
    return [];
  }
}

export function addBodyMeasurement(
  input: { part: string; valueCm: number; date?: string; note?: string },
  opts: { store?: ToolStorage | null } = {},
): BodyMeasurement {
  const part = input.part.trim().slice(0, 40);
  if (!part) throw new Error('Measurement part is required (e.g. waist, chest, arm).');
  if (typeof input.valueCm !== 'number' || !Number.isFinite(input.valueCm) || input.valueCm <= 0 || input.valueCm > 300) {
    throw new Error('valueCm must be a number from 0 to 300 cm.');
  }
  const date = input.date ?? utcDayString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date must be YYYY-MM-DD.');
  const store = opts.store ?? defaultToolStorage();
  const entry: BodyMeasurement = {
    id: `m_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
    date,
    part,
    valueCm: Math.round(input.valueCm * 10) / 10,
    ...(input.note ? { note: input.note.slice(0, 200) } : {}),
  };
  const list = listBodyMeasurements({ store });
  list.unshift(entry);
  store?.setItem(MEASUREMENTS_KEY, JSON.stringify(list.slice(0, 500)));
  return entry;
}

export interface WorkoutSession {
  id: string;
  date: string;
  exercise: string;
  sets: number;
  repsPerSet: number;
  restSeconds: number;
  completedSets: number;
}

const WORKOUTS_KEY = 'jss_tool_workouts_v1';

export function listWorkoutSessions(opts: { store?: ToolStorage | null } = {}): WorkoutSession[] {
  const store = opts.store ?? defaultToolStorage();
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(WORKOUTS_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (w): w is WorkoutSession =>
        !!w && typeof w === 'object' && typeof (w as WorkoutSession).exercise === 'string',
    );
  } catch {
    return [];
  }
}

export function saveWorkoutSession(
  input: { exercise: string; sets: number; repsPerSet: number; restSeconds: number; completedSets: number },
  opts: { store?: ToolStorage | null } = {},
): WorkoutSession {
  if (!Number.isInteger(input.sets) || input.sets < 1 || input.sets > 50) {
    throw new Error('sets must be a whole number from 1 to 50.');
  }
  if (!Number.isInteger(input.repsPerSet) || input.repsPerSet < 1 || input.repsPerSet > 1000) {
    throw new Error('repsPerSet must be a whole number from 1 to 1000.');
  }
  if (!Number.isInteger(input.restSeconds) || input.restSeconds < 0 || input.restSeconds > 3600) {
    throw new Error('restSeconds must be a whole number from 0 to 3600.');
  }
  if (!Number.isInteger(input.completedSets) || input.completedSets < 0 || input.completedSets > input.sets) {
    throw new Error('completedSets must be a whole number from 0 to sets.');
  }
  const store = opts.store ?? defaultToolStorage();
  const entry: WorkoutSession = {
    id: `w_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
    date: utcDayString(),
    exercise: input.exercise.trim().slice(0, 40) || 'workout',
    sets: input.sets,
    repsPerSet: input.repsPerSet,
    restSeconds: input.restSeconds,
    completedSets: input.completedSets,
  };
  const list = listWorkoutSessions({ store });
  list.unshift(entry);
  store?.setItem(WORKOUTS_KEY, JSON.stringify(list.slice(0, 200)));
  return entry;
}

// ---------------------------------------------------------------------------
// Heart-rate readings (#22): the app CANNOT measure heart rate itself —
// there is no web heart-rate sensor. What IS real is logging a reading
// you took on your own watch / band / cuff. Every entry is labelled
// with its source ("watch-measured, entered by you") and the panel
// always says the app did not measure it.
// ---------------------------------------------------------------------------

export interface HeartRateReading {
  id: string;
  date: string;
  bpm: number;
  source: string;
  note?: string;
}

const HEART_RATE_KEY = 'jss_tool_heart_rate_v1';

export function listHeartRateReadings(opts: { store?: ToolStorage | null } = {}): HeartRateReading[] {
  const store = opts.store ?? defaultToolStorage();
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(HEART_RATE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is HeartRateReading =>
        !!r && typeof r === 'object' && typeof (r as HeartRateReading).bpm === 'number',
    );
  } catch {
    return [];
  }
}

export function addHeartRateReading(
  input: { bpm: number; date?: string; source?: string; note?: string },
  opts: { store?: ToolStorage | null } = {},
): HeartRateReading {
  if (!Number.isInteger(input.bpm) || input.bpm < 20 || input.bpm > 250) {
    throw new Error('Heart rate must be a whole number from 20 to 250 bpm.');
  }
  const date = input.date ?? utcDayString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date must be YYYY-MM-DD.');
  const store = opts.store ?? defaultToolStorage();
  const entry: HeartRateReading = {
    id: `hr_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
    date,
    bpm: input.bpm,
    source: input.source ?? 'watch-measured, entered by you',
    ...(input.note ? { note: input.note.slice(0, 200) } : {}),
  };
  const list = listHeartRateReadings({ store });
  list.unshift(entry);
  store?.setItem(HEART_RATE_KEY, JSON.stringify(list.slice(0, 500)));
  return entry;
}
