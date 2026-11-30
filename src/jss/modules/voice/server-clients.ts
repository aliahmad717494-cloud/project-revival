// @ts-nocheck
/**
 * S3 — H3-59 Medication + doctor-visit manager (client) + goals client
 * + H3-92 Universal clipboard (client).
 *
 * These clients consume S2's EXACT contracts — no route is invented:
 *   medicine:  POST/GET /api/v1/medicine, GET /api/v1/medicine/due, POST /api/v1/medicine/:id/taken
 *   goals:     POST/GET /api/v1/goals, POST /api/v1/goals/:id/progress
 *   clipboard: POST/GET /api/v1/clipboard, GET /api/v1/clipboard/latest
 * All calls go through an injected fetch (tests use a mock; the panel
 * uses same-origin fetch). When the server answers 404 the client
 * reports `server_route_missing` honestly — the feature is then
 * WIRED-BUT-BLOCKED, not faked. Doctor-visit entries have NO server
 * route in the brief, so they are stored locally in the same module.
 */
import { s3Load, s3Save } from './local-store';
import { getApiBaseUrl } from '../config';

export type FetchFn = typeof fetch;

export interface ClientResult<T> {
  ok: boolean;
  data: T | null;
  /** 'server_route_missing' | 'http_<status>' | 'network_error' | null */
  error: string | null;
}

async function callJson<T>(fetchFn: FetchFn, url: string, init?: RequestInit): Promise<ClientResult<T>> {
  let res: Response;
  try {
    res = await fetchFn(url, { headers: { 'content-type': 'application/json' }, ...init });
  } catch {
    return { ok: false, data: null, error: 'network_error' };
  }
  if (res.status === 404) return { ok: false, data: null, error: 'server_route_missing' };
  if (!res.ok) return { ok: false, data: null, error: `http_${res.status}` };
  try {
    return { ok: true, data: (await res.json()) as T, error: null };
  } catch {
    return { ok: false, data: null, error: 'network_error' };
  }
}

/* ---------------- Medicine (H3-59) ---------------- */

export interface Medicine {
  id: string;
  name: string;
  dose: string;
  times: string[];
}

export function listMedicine(fetchFn: FetchFn, baseUrl = getApiBaseUrl()): Promise<ClientResult<Medicine[]>> {
  return callJson<Medicine[]>(fetchFn, `${baseUrl}/medicine`);
}

export function addMedicine(fetchFn: FetchFn, medicine: Omit<Medicine, 'id'>, baseUrl = getApiBaseUrl()): Promise<ClientResult<Medicine>> {
  return callJson<Medicine>(fetchFn, `${baseUrl}/medicine`, { method: 'POST', body: JSON.stringify(medicine) });
}

export function dueMedicine(fetchFn: FetchFn, baseUrl = getApiBaseUrl()): Promise<ClientResult<Medicine[]>> {
  return callJson<Medicine[]>(fetchFn, `${baseUrl}/medicine/due`);
}

export function markMedicineTaken(fetchFn: FetchFn, id: string, baseUrl = getApiBaseUrl()): Promise<ClientResult<unknown>> {
  return callJson(fetchFn, `${baseUrl}/medicine/${encodeURIComponent(id)}/taken`, { method: 'POST', body: JSON.stringify({}) });
}

export interface DoctorVisit {
  id: string;
  doctor: string;
  date: string; // ISO date
  notes: string;
}

export const DOCTOR_VISITS_KEY = 'ali-ai-voice-agent.doctor-visits.v1';

export function listDoctorVisits(): DoctorVisit[] {
  return s3Load<DoctorVisit[]>(DOCTOR_VISITS_KEY, []);
}

export function addDoctorVisit(visit: Omit<DoctorVisit, 'id'>): DoctorVisit {
  const full: DoctorVisit = { ...visit, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
  const visits = listDoctorVisits();
  visits.push(full);
  s3Save(DOCTOR_VISITS_KEY, visits);
  return full;
}

export const MEDICINE_NOTE = 'Medicine reminders use the server medicine store when it exists; doctor visits are stored on this device (no server route for visits in this build).';

/* ---------------- Goals (S2 contract) ---------------- */

export interface Goal {
  id: string;
  title: string;
  progress: number;
}

export function listGoals(fetchFn: FetchFn, baseUrl = getApiBaseUrl()): Promise<ClientResult<Goal[]>> {
  return callJson<Goal[]>(fetchFn, `${baseUrl}/goals`);
}

export function addGoal(fetchFn: FetchFn, goal: Omit<Goal, 'id' | 'progress'>, baseUrl = getApiBaseUrl()): Promise<ClientResult<Goal>> {
  return callJson<Goal>(fetchFn, `${baseUrl}/goals`, { method: 'POST', body: JSON.stringify(goal) });
}

export function addGoalProgress(fetchFn: FetchFn, id: string, progress: number, baseUrl = getApiBaseUrl()): Promise<ClientResult<Goal>> {
  return callJson<Goal>(fetchFn, `${baseUrl}/goals/${encodeURIComponent(id)}/progress`, { method: 'POST', body: JSON.stringify({ progress }) });
}

/* ---------------- Clipboard (H3-92) ---------------- */

export interface ClipboardEntry {
  id: string;
  text: string;
  createdAt: number;
}

export function pushClipboard(fetchFn: FetchFn, text: string, baseUrl = getApiBaseUrl()): Promise<ClientResult<ClipboardEntry>> {
  return callJson<ClipboardEntry>(fetchFn, `${baseUrl}/clipboard`, { method: 'POST', body: JSON.stringify({ text }) });
}

export function listClipboard(fetchFn: FetchFn, baseUrl = getApiBaseUrl()): Promise<ClientResult<ClipboardEntry[]>> {
  return callJson<ClipboardEntry[]>(fetchFn, `${baseUrl}/clipboard`);
}

export function latestClipboard(fetchFn: FetchFn, baseUrl = getApiBaseUrl()): Promise<ClientResult<ClipboardEntry>> {
  return callJson<ClipboardEntry>(fetchFn, `${baseUrl}/clipboard/latest`);
}

export const CLIPBOARD_NOTE = 'Syncs through your own server; cross-device paste needs the server hosted and reachable from both devices.';
