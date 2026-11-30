// @ts-nocheck
/**
 * Detector event log — a small in-memory, append-only log of REAL
 * wake-word detector lifecycle events, driven by the adapters and the
 * app (never by timers or guesses). The UI (main view) shows the recent
 * events so "wake-word listening on" can be checked against what
 * actually happened: detector started, mic stream live, wake phrase
 * detected (with score + timestamp), command capture started, detector
 * stopped, microphone muted.
 *
 * In-memory only (not persisted): the events describe this session's
 * live detector, and the Admin error log remains the persistent record
 * for errors.
 */
export type DetectorEventType =
  | 'detector-started'
  | 'detector-suspended'
  | 'detector-stopped'
  | 'detector-start-failed'
  | 'mic-stream-active'
  | 'wake-detected'
  /**
   * A stage-1 detection fired but is HELD for end-window
   * confirmation (Stream E — phrase tolerance < 100%). Auto-capture
   * has NOT started yet; it starts only when the end-window re-score
   * beats the confirmation bar (then `wake-detected` fires), or the
   * hold is dropped (`wake-confirmation-rejected`). The detail
   * carries the stage-1 score and the bar, so a held detection is
   * never mistaken for a confirmed one.
   */
  | 'wake-confirmation-held'
  /**
   * A held stage-1 detection's end-window re-score did NOT beat the
   * confirmation bar (or the hold expired with no scorable window),
   * so no auto-capture started and no detection was reported. The
   * detail carries the stage-1 score, the end-window score (or that
   * there was none — a D2/energy-skipped window has no score and
   * none is invented), and the bar. This is the honest record of
   * "the model fired once, then thought better of it".
   */
  | 'wake-confirmation-rejected'
  | 'command-capture-started'
  /**
   * A model score ABOVE the live threshold, on a window the model
   * actually ran on (Stream A, smart wake controls). Below-threshold
   * scores are NOT logged — at ~10 ticks/s they would flood the
   * capped (50) log and drown the lifecycle events. An above-threshold
   * frame is the diagnostic case: it counts toward the 2-frame
   * trigger, so a run of these with no `wake-detected` after them
   * means the trigger/cooldown/refractory held it back. A window
   * skipped by the D2 pre-gate (or the energy gate) never produces
   * this event — the model never ran, so there is no score.
   */
  | 'wake-model-scored'
  /**
   * Command capture finished with a final transcript (emitted by the
   * app in handleFinalTranscript, wake-initiated captures only, so it
   * pairs with `command-capture-started`). Aborted / errored captures
   * end without this event — they are covered by the existing speech
   * error logging instead.
   */
  | 'command-capture-completed'
  /**
   * The app returned to idle after a wake-initiated capture cycle, so
   * wake-word listening is again the active path (the detector itself
   * never stopped during capture). Emitted only when the cycle was
   * wake-initiated; a user Stop aborts the cycle and clears the flag
   * without emitting.
   */
  | 'wake-listening-resumed'
  | 'microphone-muted'
  /**
   * D2 pre-gate decisions. A skipped window means the model never ran,
   * so there is NO model score to report — the detail carries the
   * measured flatness + modulation and which rule failed instead.
   * Logged on transition only (first skip of a run / first pass after
   * skips, plus a re-log at most every 5 s during a long skip run) so
   * a 100 ms scoring tick cannot flood the capped (50) log; the
   * latest decision is always visible in the Admin D2 section.
   */
  | 'd2-gate-skipped'
  | 'd2-gate-passed';

export interface DetectorEvent {
  id: string;
  at: number;
  type: DetectorEventType;
  detail: string;
}

export const DETECTOR_EVENT_MAX_ENTRIES = 50;

let events: DetectorEvent[] = [];
/**
 * How many entries were dropped because the cap was reached (C-40:
 * caps are correct, but the loss must be visible — the diagnostics
 * export states "oldest N dropped"). In-memory only, like the log
 * itself; reset by `clearDetectorEvents()`.
 */
let droppedCount = 0;
const listeners = new Set<() => void>();

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Record one detector event. Returns the stored entry. */
export function logDetectorEvent(type: DetectorEventType, detail: string): DetectorEvent {
  const entry: DetectorEvent = { id: uid(), at: Date.now(), type, detail: String(detail) };
  const next = [...events, entry];
  droppedCount += Math.max(0, next.length - DETECTOR_EVENT_MAX_ENTRIES);
  events = next.slice(-DETECTOR_EVENT_MAX_ENTRIES);
  listeners.forEach((l) => l());
  return entry;
}

/** How many entries were dropped because the cap was reached. */
export function getDetectorEventsDroppedCount(): number {
  return droppedCount;
}

/** Recent events, oldest first. */
export function listDetectorEvents(): DetectorEvent[] {
  return [...events];
}

/** Remove all entries (used by tests). */
export function clearDetectorEvents(): void {
  events = [];
  droppedCount = 0;
  listeners.forEach((l) => l());
}

export function subscribeDetectorEvents(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
