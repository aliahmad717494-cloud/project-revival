// @ts-nocheck
/**
 * Tools §AG Stream 6 — local stores for the Daily life & productivity
 * tools (#91–100). LOCAL ONLY (localStorage, this device only) — the
 * same honest pattern as src/modules/reminders/reminders.ts. No TXS
 * sync, no server, no background push: a to-do / shopping item /
 * habit / plan only exists on this device until the user opens the
 * app. Server-backed siblings are NOT rebuilt here: expenses live in
 * server/lib/expenses.js and birthdays in server/lib/birthdays.js.
 *
 * Every store is a tiny JSON list under its own key with an in-memory
 * fallback when localStorage is unavailable (private mode / tests).
 * All dates are plain YYYY-MM-DD strings — no timezone math, so
 * behaviour is identical in every timezone.
 */
export interface TodoItem { id: string; title: string; done: boolean; createdAt: number; completedAt: number | null }
export interface ShoppingItem { id: string; name: string; qty: string | null; done: boolean; createdAt: number }
export interface IncomeEntry { id: string; amount: number; currency: string; owner: string | null; source: string; date: string; note: string | null; createdAt: number }
export interface Habit { id: string; name: string; createdAt: number; completions: string[] }
export interface PlanEvent { id: string; title: string; date: string; time: string | null; note: string | null; createdAt: number }

const KEYS = {
  todos: 'jss.tools.todo.v1',
  shopping: 'jss.tools.shopping.v1',
  income: 'jss.tools.income.v1',
  habits: 'jss.tools.habits.v1',
  plans: 'jss.tools.calendar.v1',
} as const;

/**
 * P1 privacy fix (25 Nov 2026) — the income store used to live under
 * ONE unscoped key (`jss.tools.income.v1`) with no identity at all:
 * every account on the same browser profile read and wrote the same
 * list, and the panel formatted the raw number in the VIEWER's
 * currency, so a Pakistan user's Rs 5,000 Salary showed up as
 * $5,000.00 to a US user. Both defects are fixed here:
 *
 * - Per-owner keys: `jss.tools.income.v1:u:<url-encoded email>`.
 *   The owner is the SIGNED-IN account email only (never the
 *   admin-assigned chat email, never a device placeholder).
 * - Fail closed: with no owner set (signed out / unknown identity)
 *   every income read returns empty and every write is refused.
 *   Logout therefore hides the previous user's entries immediately.
 * - Per-entry owner + currency: each entry records who wrote it and
 *   in which currency, and reads filter on the owner (defence in
 *   depth — even a foreign entry inside a scoped key is never
 *   returned). Display uses the ENTRY's currency, never the viewer's.
 *
 * Legacy unscoped entries (written before this fix, owner unknown)
 * are NOT auto-assigned to whoever signs in next — that would hand
 * one user's data to another. On the first sign-in after the fix
 * they are QUARANTINED (see quarantineLegacyIncome): moved verbatim
 * to `jss.tools.income.v1.quarantined`, invisible to every user,
 * never deleted. An admin who verifies ownership can reclaim them
 * for a named owner with reclaimQuarantinedIncome(); on a device
 * previously shared by several users, do NOT reclaim blindly.
 */
const INCOME_QUARANTINE_KEY = 'jss.tools.income.v1.quarantined';

/** Normalised owner identity: trimmed, lower-cased email, or null when not a plausible email. */
export function normalizeIncomeOwner(email: string | null | undefined): string | null {
  if (typeof email !== 'string') return null;
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return null;
  return clean;
}

let currentIncomeOwner: string | null = null;
let currentIncomeCurrency: string = 'PKR';

function incomeKeyFor(owner: string): string {
  return `${KEYS.income}:u:${encodeURIComponent(owner)}`;
}

/**
 * Set the income owner for this session. Called by the IncomePanel
 * (from its userEmail prop) and by App on every sign-in / sign-out
 * (so voice income actions share the same scope). Passing null
 * clears the owner — reads go empty, writes are refused.
 */
export function setIncomeOwner(email: string | null | undefined, currency?: string | null): void {
  const owner = normalizeIncomeOwner(email);
  currentIncomeOwner = owner;
  if (typeof currency === 'string' && /^[A-Z]{3}$/.test(currency.trim().toUpperCase())) {
    currentIncomeCurrency = currency.trim().toUpperCase();
  } else if (owner === null) {
    currentIncomeCurrency = 'PKR';
  }
  if (owner !== null) {
    // Idempotent: a no-op once the legacy key is gone (quarantine
    // removes it), so every sign-in is safe to run this through.
    quarantineLegacyIncome();
  }
}

/** The currently scoped income owner (null = signed out / unknown). */
export function getIncomeOwner(): string | null {
  return currentIncomeOwner;
}

/** Test/session helper: clear the owner without touching stored data. */
export function clearIncomeOwner(): void {
  currentIncomeOwner = null;
  currentIncomeCurrency = 'PKR';
}

const scopedMemory: Record<string, unknown[]> = {};

function readScoped<T>(scopedKey: string): T[] {
  try {
    const raw = localStorage.getItem(scopedKey);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch { return ((scopedMemory[scopedKey] as T[] | undefined) ?? []).slice(); }
}

function writeScoped<T>(scopedKey: string, list: T[]): void {
  try { localStorage.setItem(scopedKey, JSON.stringify(list)); } catch { scopedMemory[scopedKey] = list.slice() as unknown[]; }
}

function readLegacyIncomeRaw(): unknown[] {
  try {
    const raw = localStorage.getItem(KEYS.income);
    return raw ? (JSON.parse(raw) as unknown[]) : [];
  } catch { return []; }
}

export interface QuarantinedIncome { quarantinedAt: string; entries: IncomeEntry[] }

/**
 * Move pre-fix unscoped entries out of the shared key into
 * quarantine. The shared key is removed afterwards, so no user can
 * ever read the unowned entries again through the store. Nothing is
 * deleted: the quarantined payload keeps every entry verbatim (with
 * owner: null, currency: 'PKR' stamped on — pre-fix entries were
 * recorded in PKR by construction). Returns how many entries moved.
 */
export function quarantineLegacyIncome(): { moved: number } {
  const legacy = readLegacyIncomeRaw();
  if (legacy.length === 0) {
    try { localStorage.removeItem(KEYS.income); } catch { /* already gone */ }
    return { moved: 0 };
  }
  const stamped: IncomeEntry[] = legacy.map((raw) => {
    const e = raw as Partial<IncomeEntry> & { amountPkr?: number };
    const amount = typeof e.amount === 'number' ? e.amount : typeof e.amountPkr === 'number' ? e.amountPkr : 0;
    return {
      id: typeof e.id === 'string' ? e.id : `legacy-${Math.floor(Math.random() * 1e9)}`,
      amount, currency: 'PKR', owner: null,
      source: typeof e.source === 'string' ? e.source : '',
      date: typeof e.date === 'string' ? e.date : '',
      note: typeof e.note === 'string' ? e.note : null,
      createdAt: typeof e.createdAt === 'number' ? e.createdAt : 0,
    };
  }).filter((e) => typeof e.amount === 'number' && Number.isFinite(e.amount));
  let existing: QuarantinedIncome | null = null;
  try {
    const raw = localStorage.getItem(INCOME_QUARANTINE_KEY);
    existing = raw ? (JSON.parse(raw) as QuarantinedIncome) : null;
  } catch { existing = null; }
  const seen = new Set((existing?.entries ?? []).map((e) => e.id));
  const merged = [...(existing?.entries ?? []), ...stamped.filter((e) => !seen.has(e.id))];
  const payload: QuarantinedIncome = {
    quarantinedAt: existing?.quarantinedAt ?? new Date().toISOString(),
    entries: merged,
  };
  try { localStorage.setItem(INCOME_QUARANTINE_KEY, JSON.stringify(payload)); } catch { /* quarantine kept in memory only if storage fails */ }
  try { localStorage.removeItem(KEYS.income); } catch { /* key removal best-effort */ }
  return { moved: stamped.length };
}

/** Quarantined pre-fix entries (read-only copy). Empty when there are none. */
export function getQuarantinedIncome(): IncomeEntry[] {
  try {
    const raw = localStorage.getItem(INCOME_QUARANTINE_KEY);
    if (!raw) return [];
    return ((JSON.parse(raw) as QuarantinedIncome).entries ?? []).slice();
  } catch { return []; }
}

export function quarantinedIncomeCount(): number {
  return getQuarantinedIncome().length;
}

/**
 * Reclaim quarantined entries for a NAMED owner, after ownership has
 * been verified out of band (e.g. the device had a single user).
 * Entries are stamped with that owner + PKR and moved into the
 * owner's scoped store; the quarantine is then empty. Returns how
 * many entries were reclaimed. Never call blindly on a device
 * previously shared by several users — ownership cannot be proven
 * from the quarantined data itself.
 */
export function reclaimQuarantinedIncome(ownerEmail: string): { reclaimed: number } {
  const owner = normalizeIncomeOwner(ownerEmail);
  if (!owner) return { reclaimed: 0 };
  const quarantined = getQuarantinedIncome();
  if (quarantined.length === 0) return { reclaimed: 0 };
  const key = incomeKeyFor(owner);
  const list = readScoped<IncomeEntry>(key);
  const seen = new Set(list.map((e) => e.id));
  for (const e of quarantined) {
    if (!seen.has(e.id)) list.push({ ...e, owner, currency: 'PKR' });
  }
  list.sort((a, b) => b.createdAt - a.createdAt);
  writeScoped(key, list);
  try { localStorage.removeItem(INCOME_QUARANTINE_KEY); } catch { /* best-effort */ }
  return { reclaimed: quarantined.length };
}

type StoreKey = keyof typeof KEYS;

const memory: Record<StoreKey, unknown[]> = { todos: [], shopping: [], income: [], habits: [], plans: [] };

function read<T>(key: StoreKey): T[] {
  try {
    const raw = localStorage.getItem(KEYS[key]);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch { return (memory[key] as T[]).slice(); }
}

function write<T>(key: StoreKey, list: T[]): void {
  try { localStorage.setItem(KEYS[key], JSON.stringify(list)); } catch { memory[key] = list.slice() as unknown[]; }
}

function newId(): string {
  try { return crypto.randomUUID(); } catch { return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`; }
}

function cleanText(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** YYYY-MM-DD for a Date, in LOCAL time (the user's own calendar day). */
export function dayString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidDayString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00`);
  return !Number.isNaN(d.getTime()) && dayString(d) === value;
}

/* ------------------------------------------------------------------ */
/* #91 To-Do List — local. Voice "add task" stays TXS-backed          */
/* (create_task); this list is the on-device list the panel manages,  */
/* and voice can list / complete / clear it.                          */
/* ------------------------------------------------------------------ */

export function listTodos(): TodoItem[] { return read<TodoItem>('todos'); }

export function addTodo(title: string): TodoItem | null {
  const clean = cleanText(title);
  if (!clean) return null;
  const item: TodoItem = { id: newId(), title: clean, done: false, createdAt: Date.now(), completedAt: null };
  const list = read<TodoItem>('todos');
  list.unshift(item);
  write('todos', list);
  return item;
}

export function completeTodo(id: string): TodoItem | null {
  const list = read<TodoItem>('todos');
  const item = list.find((t) => t.id === id);
  if (!item || item.done) return null;
  item.done = true;
  item.completedAt = Date.now();
  write('todos', list);
  return item;
}

/** Complete the first open to-do whose title contains `needle` (case-insensitive). */
export function completeTodoByTitle(needle: string): TodoItem | null {
  const n = cleanText(needle).toLowerCase();
  if (!n) return null;
  const open = read<TodoItem>('todos').find((t) => !t.done && t.title.toLowerCase().includes(n));
  return open ? completeTodo(open.id) : null;
}

export function clearCompletedTodos(): number {
  const list = read<TodoItem>('todos');
  const kept = list.filter((t) => !t.done);
  const removed = list.length - kept.length;
  write('todos', kept);
  return removed;
}

/* ------------------------------------------------------------------ */
/* #92 Shopping List — local.                                         */
/* ------------------------------------------------------------------ */

export function listShopping(): ShoppingItem[] { return read<ShoppingItem>('shopping'); }

export function addShoppingItem(name: string, qty: string | null = null): ShoppingItem | null {
  const clean = cleanText(name);
  if (!clean) return null;
  const item: ShoppingItem = { id: newId(), name: clean, qty: cleanText(qty, 40) || null, done: false, createdAt: Date.now() };
  const list = read<ShoppingItem>('shopping');
  list.unshift(item);
  write('shopping', list);
  return item;
}

export function checkShoppingItem(id: string): ShoppingItem | null {
  const list = read<ShoppingItem>('shopping');
  const item = list.find((s) => s.id === id);
  if (!item || item.done) return null;
  item.done = true;
  write('shopping', list);
  return item;
}

export function checkShoppingItemByName(needle: string): ShoppingItem | null {
  const n = cleanText(needle).toLowerCase();
  if (!n) return null;
  const open = read<ShoppingItem>('shopping').find((s) => !s.done && s.name.toLowerCase().includes(n));
  return open ? checkShoppingItem(open.id) : null;
}

export function clearCheckedShopping(): number {
  const list = read<ShoppingItem>('shopping');
  const kept = list.filter((s) => !s.done);
  const removed = list.length - kept.length;
  write('shopping', kept);
  return removed;
}

/* ------------------------------------------------------------------ */
/* #94 Income Tracker — PER-USER, per-entry currency (P1 fix).        */
/* Amounts are recorded in the owner's currency at entry time (the    */
/* currency of the owner's country; PKR when the country is          */
/* unknown — the pre-fix default). The panel and voice totals use     */
/* the entry's own currency, never the viewer's, so one user's PKR   */
/* amount is never relabelled as another user's USD. With no owner   */
/* set (signed out) every function fails closed: reads are empty,    */
/* writes are refused, deletes fail.                                 */
/* ------------------------------------------------------------------ */

/** This owner's entries only — foreign entries are never returned, even if present in the scoped key. */
export function listIncome(): IncomeEntry[] {
  if (!currentIncomeOwner) return [];
  return readScoped<IncomeEntry>(incomeKeyFor(currentIncomeOwner))
    .filter((e) => e.owner === currentIncomeOwner);
}

export function addIncome(amount: number, source: string, date: string, note: string | null = null): IncomeEntry | null {
  if (!currentIncomeOwner) return null;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return null;
  const cleanSource = cleanText(source, 100);
  if (!cleanSource) return null;
  if (!isValidDayString(date)) return null;
  const entry: IncomeEntry = {
    id: newId(), amount: Math.round(amount * 100) / 100,
    currency: currentIncomeCurrency, owner: currentIncomeOwner,
    source: cleanSource, date, note: cleanText(note) || null, createdAt: Date.now(),
  };
  const key = incomeKeyFor(currentIncomeOwner);
  const list = readScoped<IncomeEntry>(key);
  list.unshift(entry);
  writeScoped(key, list);
  return entry;
}

/** Deletes only the caller's own entry; another user's id returns false and deletes nothing. */
export function deleteIncome(id: string): boolean {
  if (!currentIncomeOwner) return false;
  const key = incomeKeyFor(currentIncomeOwner);
  const list = readScoped<IncomeEntry>(key);
  const kept = list.filter((e) => !(e.id === id && e.owner === currentIncomeOwner));
  if (kept.length === list.length) return false;
  writeScoped(key, kept);
  return true;
}

/**
 * Total income for one YYYY-MM month, in `currency` (default: the
 * current owner's currency). Only entries recorded in that currency
 * are summed — amounts in another currency are never silently added
 * to a total in this one. Use incomeTotalsByCurrency() to see the
 * other-currency part of the month.
 */
export function incomeTotalForMonth(month: string, currency?: string | null): number {
  if (!/^\d{4}-\d{2}$/.test(month)) return 0;
  if (!currentIncomeOwner) return 0;
  const want = (typeof currency === 'string' && /^[A-Z]{3}$/.test(currency.trim().toUpperCase()))
    ? currency.trim().toUpperCase()
    : currentIncomeCurrency;
  return listIncome()
    .filter((e) => e.date.startsWith(month) && (e.currency ?? 'PKR') === want)
    .reduce((sum, e) => sum + e.amount, 0);
}

/** Month totals split by the currency each entry was recorded in. */
export function incomeTotalsByCurrency(month: string): Record<string, number> {
  const totals: Record<string, number> = {};
  if (!/^\d{4}-\d{2}$/.test(month)) return totals;
  for (const e of listIncome()) {
    if (!e.date.startsWith(month)) continue;
    const code = e.currency ?? 'PKR';
    totals[code] = (totals[code] ?? 0) + e.amount;
  }
  return totals;
}

/* ------------------------------------------------------------------ */
/* #95 Habit Tracker — local. A habit is "done" once per day; the     */
/* streak is consecutive done-days ending today (or yesterday when    */
/* today is not done yet — a habit done yesterday is still alive).    */
/* ------------------------------------------------------------------ */

export function listHabits(): Habit[] { return read<Habit>('habits'); }

export function addHabit(name: string): Habit | null {
  const clean = cleanText(name, 100);
  if (!clean) return null;
  const exists = read<Habit>('habits').find((h) => h.name.toLowerCase() === clean.toLowerCase());
  if (exists) return exists;
  const habit: Habit = { id: newId(), name: clean, createdAt: Date.now(), completions: [] };
  const list = read<Habit>('habits');
  list.unshift(habit);
  write('habits', list);
  return habit;
}

export function completeHabit(id: string, day: string = dayString(new Date())): Habit | null {
  if (!isValidDayString(day)) return null;
  const list = read<Habit>('habits');
  const habit = list.find((h) => h.id === id);
  if (!habit || habit.completions.includes(day)) return null;
  habit.completions.push(day);
  habit.completions.sort();
  write('habits', list);
  return habit;
}

export function completeHabitByName(name: string, day: string = dayString(new Date())): Habit | null {
  const n = cleanText(name, 100).toLowerCase();
  if (!n) return null;
  const habit = read<Habit>('habits').find((h) => h.name.toLowerCase().includes(n));
  return habit ? completeHabit(habit.id, day) : null;
}

export function deleteHabit(id: string): boolean {
  const list = read<Habit>('habits');
  const kept = list.filter((h) => h.id !== id);
  if (kept.length === list.length) return false;
  write('habits', kept);
  return true;
}

/**
 * Current streak in days. Pure + timezone-independent: `today` is a
 * YYYY-MM-DD string supplied by the caller (tests pass a fixed day).
 * Counts back from today; if today is not done yet the streak runs
 * through yesterday (the habit is still alive).
 */
export function habitStreak(habit: Habit, today: string): number {
  if (!isValidDayString(today)) return 0;
  const done = new Set(habit.completions);
  const cursor = new Date(`${today}T00:00:00`);
  if (!done.has(today)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (done.has(dayString(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function habitDoneToday(habit: Habit, today: string): boolean {
  return habit.completions.includes(today);
}

/* ------------------------------------------------------------------ */
/* #97 Calendar Planner — local. Voice "add calendar event" stays     */
/* TXS-backed (create_calendar_event); this planner is the on-device  */
/* list the panel manages, and voice can read it back.                */
/* ------------------------------------------------------------------ */

export function listPlanEvents(): PlanEvent[] { return read<PlanEvent>('plans'); }

export function addPlanEvent(title: string, date: string, time: string | null = null, note: string | null = null): PlanEvent | null {
  const clean = cleanText(title);
  if (!clean || !isValidDayString(date)) return null;
  const cleanTime = typeof time === 'string' && /^\d{2}:\d{2}$/.test(time.trim()) ? time.trim() : null;
  const ev: PlanEvent = { id: newId(), title: clean, date, time: cleanTime, note: cleanText(note) || null, createdAt: Date.now() };
  const list = read<PlanEvent>('plans');
  list.push(ev);
  list.sort((a, b) => (`${a.date} ${a.time ?? ''}`).localeCompare(`${b.date} ${b.time ?? ''}`));
  write('plans', list);
  return ev;
}

export function deletePlanEvent(id: string): boolean {
  const list = read<PlanEvent>('plans');
  const kept = list.filter((e) => e.id !== id);
  if (kept.length === list.length) return false;
  write('plans', kept);
  return true;
}

/** Events on one day, in time order (untimed first). */
export function planEventsOn(day: string): PlanEvent[] {
  if (!isValidDayString(day)) return [];
  return read<PlanEvent>('plans')
    .filter((e) => e.date === day)
    .sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
}

/** Upcoming events from `fromDay` (inclusive), at most `limit`. */
export function upcomingPlanEvents(fromDay: string, limit = 10): PlanEvent[] {
  if (!isValidDayString(fromDay)) return [];
  return read<PlanEvent>('plans')
    .filter((e) => e.date >= fromDay)
    .sort((a, b) => (`${a.date} ${a.time ?? ''}`).localeCompare(`${b.date} ${b.time ?? ''}`))
    .slice(0, Math.max(0, limit));
}
