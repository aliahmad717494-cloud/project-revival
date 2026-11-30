// @ts-nocheck
/**
 * S3 — H3-21 Personal AI twin (style profile) + H3-22 Memory timeline
 * + H3-23 Relationship memory + H3-26 Personal knowledge graph.
 *
 * All local, all the user's own data only. The twin profile (tone,
 * lehja, formality) is stored locally and visible only to the user
 * themselves; it shapes reply phrasing (addressing + closers), never
 * facts. The timeline is a read-only view over the user's own
 * activity log. Relationship notes are per-contact facts the user
 * entered. The knowledge graph is a simple list of links between the
 * user's own facts/notes/contacts/shortcuts that share a word — no
 * invented relations.
 */
import { s3Load, s3Save } from './local-store';

export type TwinTone = 'formal' | 'friendly' | 'short';
export type TwinLehja = 'pakistani-urdu' | 'neutral' | 'english';

export interface TwinProfile {
  tone: TwinTone;
  lehja: TwinLehja;
  /** 1 (very casual) – 3 (very formal). */
  formality: 1 | 2 | 3;
}

export const TWIN_PROFILE_KEY = 'ali-ai-voice-agent.twin-profile.v1';
export const DEFAULT_TWIN_PROFILE: TwinProfile = { tone: 'friendly', lehja: 'pakistani-urdu', formality: 2 };

export function loadTwinProfile(): TwinProfile {
  const raw = s3Load<Partial<TwinProfile>>(TWIN_PROFILE_KEY, {});
  return { ...DEFAULT_TWIN_PROFILE, ...raw };
}

export function saveTwinProfile(p: TwinProfile): TwinProfile {
  s3Save(TWIN_PROFILE_KEY, p);
  return p;
}

/** Apply the style profile to a reply's phrasing (wording only — never changes facts). */
export function applyTwinStyle(reply: string, profile: TwinProfile, ownerName?: string | null): string {
  let out = reply;
  if (profile.tone === 'short') {
    // Short: keep the first sentence only when the reply is multi-sentence.
    const first = out.split(/(?<=[.!؟])\s+/)[0];
    if (first && first.length < out.length) out = first;
  }
  if (ownerName && profile.formality >= 2 && !out.includes(ownerName)) {
    out = `Ji ${ownerName}, ${out.charAt(0).toLowerCase()}${out.slice(1)}`;
  }
  if (profile.tone === 'formal' && profile.lehja === 'pakistani-urdu') {
    out = out.replace(/^Ji /, 'Ji, ');
  }
  return out;
}

/* ---------------- H3-22 Memory timeline ---------------- */

export interface ActivityEntry {
  id: string;
  at: number; // epoch ms
  kind: string; // 'question' | 'action' | 'reminder' | 'note' | ...
  text: string;
}

export const ACTIVITY_LOG_KEY = 'ali-ai-voice-agent.activity-log.v1';

export function logActivity(kind: string, text: string): ActivityEntry {
  const entry: ActivityEntry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), kind, text };
  const log = s3Load<ActivityEntry[]>(ACTIVITY_LOG_KEY, []);
  log.unshift(entry);
  s3Save(ACTIVITY_LOG_KEY, log.slice(0, 500));
  return entry;
}

export function listActivity(): ActivityEntry[] {
  return s3Load<ActivityEntry[]>(ACTIVITY_LOG_KEY, []);
}

export function dayKey(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Group the user's own activity by day (newest day first). Read-only view. */
export function activityByDay(entries: ActivityEntry[] = listActivity()): Array<{ day: string; entries: ActivityEntry[] }> {
  const groups = new Map<string, ActivityEntry[]>();
  for (const e of entries) {
    const k = dayKey(e.at);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(e);
  }
  return [...groups.entries()].map(([day, list]) => ({ day, entries: list })).sort((a, b) => (a.day < b.day ? 1 : -1));
}

/* ---------------- H3-23 Relationship memory ---------------- */

export interface ContactNote {
  contactName: string;
  birthday: string | null; // ISO date or null
  likes: string[];
  lastTalked: string | null; // ISO date or null
  notes: string;
}

export const CONTACT_NOTES_KEY = 'ali-ai-voice-agent.contact-notes.v1';

export function listContactNotes(): ContactNote[] {
  return s3Load<ContactNote[]>(CONTACT_NOTES_KEY, []);
}

export function saveContactNote(note: ContactNote): ContactNote {
  const notes = listContactNotes().filter((n) => n.contactName.toLowerCase() !== note.contactName.toLowerCase());
  notes.push(note);
  s3Save(CONTACT_NOTES_KEY, notes);
  return note;
}

export function contactNoteFor(name: string): ContactNote | null {
  return listContactNotes().find((n) => n.contactName.toLowerCase() === name.trim().toLowerCase()) ?? null;
}

/* ---------------- H3-26 Personal knowledge graph ---------------- */

export interface GraphNode {
  id: string;
  kind: 'fact' | 'note' | 'contact' | 'shortcut';
  label: string;
}

export interface GraphLink {
  from: string;
  to: string;
  /** The shared word that links them — the ONLY relation claimed. */
  sharedWord: string;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  links: GraphLink[];
}

/**
 * Build a simple graph: two of the user's own items link when they
 * share a non-trivial word (length >= 4). No invented relations —
 * every link names the shared word.
 */
export function buildKnowledgeGraph(nodes: GraphNode[]): KnowledgeGraph {
  const stop = new Set(['with', 'that', 'this', 'from', 'your', 'have', 'what', 'when', 'kya', 'hai', 'ka', 'ki']);
  const wordsOf = (label: string) => new Set(
    label.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF ]/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !stop.has(w)),
  );
  const links: GraphLink[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = wordsOf(nodes[i].label);
      const b = wordsOf(nodes[j].label);
      const shared = [...a].find((w) => b.has(w));
      if (shared) links.push({ from: nodes[i].id, to: nodes[j].id, sharedWord: shared });
    }
  }
  return { nodes, links };
}
