// @ts-nocheck
/** Reminders module — LOCAL ONLY in Phase 1 (localStorage, this device only).
 *  No TXS sync, no server, no notifications service. */
export interface LocalReminder { id: string; text: string; whenText: string | null; createdAt: number; done: boolean }

const KEY = 'ali-ai-voice-agent.reminders.v1';
let memory: LocalReminder[] = [];

function read(): LocalReminder[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LocalReminder[]) : [];
  } catch { return memory; }
}
function write(list: LocalReminder[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { memory = list; }
}

export function listReminders(): LocalReminder[] { return read(); }
export function addReminder(text: string, whenText: string | null): LocalReminder {
  const item: LocalReminder = { id: crypto.randomUUID(), text, whenText, createdAt: Date.now(), done: false };
  const list = read(); list.unshift(item); write(list);
  return item;
}
export function completeReminder(id: string): void {
  write(read().map((r) => (r.id === id ? { ...r, done: true } : r)));
}

/** Delete every local reminder. Returns how many were deleted. */
export function clearAllReminders(): number {
  const count = read().length;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  memory = [];
  return count;
}
