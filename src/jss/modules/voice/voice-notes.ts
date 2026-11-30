// @ts-nocheck
/**
 * S3 — G17 Voice-to-text notes.
 * STT transcript → note stored locally (this device). There is NO
 * server notes route in this tree (checked: no /api/v1/notes route
 * exists), so notes are local-only and the manifest says so — no
 * server route is invented. If a notes route is added later by
 * another track, `syncNoteToServer` accepts an explicit endpoint
 * from the caller; it never guesses one.
 */
import { s3Load, s3Save } from './local-store';

export interface VoiceNote {
  id: string;
  text: string;
  language: string | null;
  createdAt: number;
}

export const VOICE_NOTES_KEY = 'ali-ai-voice-agent.voice-notes.v1';

export function listVoiceNotes(): VoiceNote[] {
  return s3Load<VoiceNote[]>(VOICE_NOTES_KEY, []);
}

export function addVoiceNote(text: string, language: string | null = null): VoiceNote | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const note: VoiceNote = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, text: trimmed, language, createdAt: Date.now() };
  const notes = listVoiceNotes();
  notes.unshift(note);
  s3Save(VOICE_NOTES_KEY, notes);
  return note;
}

export function deleteVoiceNote(id: string): void {
  s3Save(VOICE_NOTES_KEY, listVoiceNotes().filter((n) => n.id !== id));
}

export const VOICE_NOTES_NOTE = 'Notes are stored on this device only — there is no server notes store in this build, so notes do not sync to other devices.';
