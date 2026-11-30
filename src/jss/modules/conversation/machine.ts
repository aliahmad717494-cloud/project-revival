// @ts-nocheck
/**
 * Conversation machine — runtime owner of the 7-state machine
 * (ULTIMATE MASTER §5.5, Stream S4).
 *
 * App calls this instead of calling `setState` directly: every state
 * change goes through `transition()`, and an invalid event is rejected
 * with a reason instead of silently moving the UI. The machine also
 * owns the continuous-conversation silence timer:
 *
 * - `continuousTimeoutSec` defaults to 8 s (S1's
 *   `validateContinuousTimeoutSec`, Tier A warn 3–30 s). The value is
 *   validated through S1's validator — never inlined here.
 * - The timeout is a SILENCE timer, restarted on every STT interim
 *   result (`noteInterim()`). On expiry the machine returns to Wake
 *   Standby SILENTLY — it speaks no "anything else?", because a spoken
 *   prompt on every timeout would itself be a false-trigger source.
 * - The UI shows the countdown in the Continuous state from
 *   `silenceDeadlineAt` (the integration stream renders it).
 * - Continuous Conversation defaults OFF (Decisions Q2, opt-in).
 *
 * Rules enforced here (not just documented):
 * - `stopAll()` never stops the detector; `mute()` stops everything.
 * - Tab-hidden stops the command session but not the detector.
 * - `Returning to Standby` is transient: entering it settles
 *   immediately to Wake Standby (both steps are recorded in the
 *   transition log, so the event log stays paired).
 * - `Interrupted` keeps the command: barge-in → Interrupted, and the
 *   interrupting speech is processed via FINAL_RESULT, never discarded.
 */
import { DEFAULT_SETTINGS_V2 } from '../settings/settings';
import { validateContinuousTimeoutSec, type ValidationOutcome } from '../settings/validation';
import {
  transitionConversation,
  type ConversationEvent,
  type ConversationState,
  type ConversationTransitionOptions,
} from '../voice-core/state-machine';

/** The UI beat between processing and speaking (design §2 C-38).
 *  Was a magic `350` in App.tsx; now a named constant owned by the
 *  conversation stream. */
export const SPEAK_DELAY_MS = 350;

/** Default silence timeout before leaving Continuous Conversation. */
export const DEFAULT_CONTINUOUS_TIMEOUT_SEC = DEFAULT_SETTINGS_V2.continuousTimeoutSec;

/** Continuous conversation is opt-in (Decisions Q2). */
export const CONTINUOUS_CONVERSATION_DEFAULT_ENABLED = DEFAULT_SETTINGS_V2.continuousConversation;

/** Cap for the in-memory transition log (oldest dropped). */
export const TRANSITION_LOG_MAX_ENTRIES = 50;

export interface ConversationTransitionLogEntry {
  from: ConversationState;
  to: ConversationState;
  event: ConversationEvent;
  at: number;
}

export interface ConversationMachineOptions {
  /** Default OFF (Decisions Q2). */
  continuousEnabled?: boolean;
  /** Seconds of silence before leaving Continuous. Default 8. */
  continuousTimeoutSec?: number;
  onTransition?: (entry: ConversationTransitionLogEntry) => void;
}

export class ConversationMachine {
  private state: ConversationState = 'wake-standby';
  private continuousEnabled: boolean;
  private timeoutSec: number;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private deadlineAt: number | null = null;
  private readonly log: ConversationTransitionLogEntry[] = [];
  private readonly onTransition?: (entry: ConversationTransitionLogEntry) => void;
  private disposed = false;

  constructor(opts: ConversationMachineOptions = {}) {
    this.continuousEnabled = opts.continuousEnabled ?? CONTINUOUS_CONVERSATION_DEFAULT_ENABLED;
    this.timeoutSec = opts.continuousTimeoutSec ?? DEFAULT_CONTINUOUS_TIMEOUT_SEC;
    this.onTransition = opts.onTransition;
  }

  getState(): ConversationState {
    return this.state;
  }

  isContinuousEnabled(): boolean {
    return this.continuousEnabled;
  }

  setContinuousEnabled(enabled: boolean): void {
    this.continuousEnabled = enabled;
    if (!enabled && this.state === 'continuous') {
      // Continuous was switched off mid-conversation: end the window.
      this.clearSilenceTimer();
      this.transition('silence-timeout');
    }
  }

  getContinuousTimeoutSec(): number {
    return this.timeoutSec;
  }

  /**
   * Validate + apply a new silence timeout through S1's validator
   * (Tier A warn 3–30 s, Tier C reject non-finite / ≤ 0, keeping the
   * previous value). Returns the validator outcome so the caller can
   * surface warnings / the rejection reason.
   */
  setContinuousTimeoutSec(input: unknown): ValidationOutcome<number> {
    const outcome = validateContinuousTimeoutSec(input, this.timeoutSec);
    if (outcome.ok) this.timeoutSec = outcome.value;
    return outcome;
  }

  /**
   * Epoch ms at which the current silence window expires, or null
   * when no silence timer is running. The UI derives the countdown
   * in the Continuous state from this.
   */
  get silenceDeadlineAt(): number | null {
    return this.deadlineAt;
  }

  /** Milliseconds of silence remaining in the current window (0 when none). */
  remainingSilenceMs(now: number = Date.now()): number {
    if (this.deadlineAt === null) return 0;
    return Math.max(0, this.deadlineAt - now);
  }

  transitionLog(): ConversationTransitionLogEntry[] {
    return [...this.log];
  }

  /**
   * The ENFORCED transition. Returns `{ ok, rejected?, hint? }`.
   * Rejected events change nothing. Entering Continuous starts the
   * silence timer; leaving it clears it. Entering Returning to
   * Standby settles immediately to Wake Standby (both steps logged).
   */
  transition(
    event: ConversationEvent,
    opts: ConversationTransitionOptions = {},
  ): { ok: boolean; rejected?: string; hint?: string; detector: 'keep-running' | 'stop' } {
    const result = transitionConversation(this.state, event, {
      continuousEnabled: this.continuousEnabled,
      ...opts,
    });
    if (result.rejected) {
      return { ok: false, rejected: result.rejected, detector: result.detector };
    }
    this.applyState(result.next, event);
    return { ok: true, hint: result.hint, detector: result.detector };
  }

  private applyState(next: ConversationState, event: ConversationEvent): void {
    const from = this.state;
    this.state = next;
    this.record(from, next, event);
    if (next === 'continuous') {
      this.startSilenceTimer();
    } else {
      this.clearSilenceTimer();
    }
    if (next === 'returning-to-standby') {
      // Transient: settle immediately to Wake Standby (design §5.5).
      const settled = transitionConversation(next, 'settle');
      if (!settled.rejected) {
        this.state = settled.next;
        this.record(next, settled.next, 'settle');
      }
    }
  }

  private record(from: ConversationState, to: ConversationState, event: ConversationEvent): void {
    const entry: ConversationTransitionLogEntry = { from, to, event, at: Date.now() };
    this.log.push(entry);
    if (this.log.length > TRANSITION_LOG_MAX_ENTRIES) {
      this.log.splice(0, this.log.length - TRANSITION_LOG_MAX_ENTRIES);
    }
    this.onTransition?.(entry);
  }

  /** STT interim result: restart the silence timer (Continuous only —
   *  a no-op elsewhere, so callers can forward every interim safely). */
  noteInterim(): void {
    if (this.disposed) return;
    if (this.state === 'continuous') this.startSilenceTimer();
    // Also accepted in Listening/Interrupted by the table, but the
    // timer only runs in Continuous — there is nothing to restart.
  }

  /** Wake word fired / mic tapped: enter Listening from Wake Standby. */
  startListening(): { ok: boolean; rejected?: string; hint?: string; detector: 'keep-running' | 'stop' } {
    return this.transition('tap-mic');
  }

  /** Barge-in while Speaking: the interrupting speech IS the next command. */
  bargeIn(): { ok: boolean; rejected?: string; detector: 'keep-running' | 'stop' } {
    return this.transition('barge-in');
  }

  /**
   * stopAll(): end the command session and return to Wake Standby.
   * NEVER stops the detector (`detector: 'keep-running'`).
   */
  stopAll(): { ok: boolean; detector: 'keep-running' | 'stop' } {
    const r = this.transition('stop');
    return { ok: r.ok, detector: r.detector };
  }

  /**
   * muteMicNow(): stop everything, detector included
   * (`detector: 'stop'`). Session-only, never persisted.
   */
  mute(): { ok: boolean; detector: 'keep-running' | 'stop' } {
    const r = this.transition('mute');
    return { ok: r.ok, detector: r.detector };
  }

  /** Tab hidden mid-session: command session ends, detector keeps running. */
  tabHidden(): { ok: boolean; detector: 'keep-running' | 'stop' } {
    const r = this.transition('tab-hidden');
    return { ok: r.ok, detector: r.detector };
  }

  private startSilenceTimer(): void {
    this.clearSilenceTimer();
    if (this.disposed) return;
    this.deadlineAt = Date.now() + this.timeoutSec * 1000;
    this.silenceTimer = setTimeout(() => {
      this.silenceTimer = null;
      this.deadlineAt = null;
      // Expiry is SILENT: no spoken prompt (it would itself be a
      // false-trigger source). The state move is the whole effect.
      this.transition('silence-timeout');
    }, this.timeoutSec * 1000);
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.deadlineAt = null;
  }

  dispose(): void {
    this.disposed = true;
    this.clearSilenceTimer();
  }
}

export function createConversationMachine(opts: ConversationMachineOptions = {}): ConversationMachine {
  return new ConversationMachine(opts);
}
