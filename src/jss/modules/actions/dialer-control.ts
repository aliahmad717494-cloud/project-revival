// @ts-nocheck
/**
 * Action: default-dialer control (backlog §AA, 19 Nov 2026).
 *
 * Voice: "call utha lo" / "call kaat do" / "call band karo" /
 * "kis ki call hai" / "call hold karo" / "call wapas lo" /
 * "speaker on/off karo" / "mute/unmute karo" / "kitni missed
 * calls hain?" — through the native dialer (src/dialer/dialer.ts).
 *
 * INTEGRATION NOTE: the parser kinds below now exist in
 * `src/modules/command-engine/parser.ts` (patch §1) and the action
 * is registered in `src/modules/actions/registry.ts` (patch §2).
 * The action is ASYNC (native bridge call) — run it via
 * `executeCommandAsync` / `processTurn`, never the sync path.
 *
 * HONESTY: on the web build (no native plugin) every control is
 * reported `unavailable` — the web page cannot control a phone call,
 * and this action never pretends it did. A refusal (not the default
 * dialer, no ringing/live call) is `unavailable` with the honest
 * reason in the user's language. The agent NEVER speaks into a SIM
 * call: answering means the agent picks up and the USER talks.
 */
import {
  answerIncomingCall,
  dialerRefusalKey,
  endLiveCall,
  getDialerMissedCalls,
  getDialerState,
  holdLiveCall,
  rejectIncomingCall,
  resumeLiveCall,
  setCallMuted,
  setCallSpeakerphone,
  type DialerDeps,
  type DialerGateCode,
} from '../../dialer/dialer';
import { announceCallerText, missedCallsSummary } from '../../dialer/call-log';
import {
  getDialerString,
  type DialerLangVariant,
  type DialerStringKey,
} from '../../dialer/dialer-strings';
import type { ActionDefinition, ActionOutcome } from './types';

export const DIALER_CONTROL_KINDS = [
  'answer_call', 'reject_call', 'end_call', 'who_is_calling',
  'hold_call', 'resume_call', 'speaker_on', 'speaker_off',
  'mute_call', 'unmute_call', 'get_missed_calls',
] as const;

/** Map the turn context language to a dialer string variant. */
function dialerLangOf(ctx: { language?: string; variant?: string }): DialerLangVariant {
  if (ctx.language === 'ur' && ctx.variant === 'roman') return 'ur-roman';
  if (ctx.language === 'ur') return 'ur';
  if (ctx.language === 'pa') return 'pa';
  if (ctx.language === 'hi') return 'hi';
  if (ctx.language === 'ar') return 'ar';
  if (ctx.language === 'it') return 'it';
  return 'en';
}

export interface DialerControlActionDeps {
  native?: DialerDeps['native'];
}

export function createDialerControlAction(
  deps: DialerControlActionDeps = {},
): ActionDefinition {
  return {
    name: 'dialer_control',
    intents: [...DIALER_CONTROL_KINDS],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: async (cmd, ctx): Promise<ActionOutcome> => {
      const lang = dialerLangOf(ctx as { language?: string; variant?: string });
      const t = (key: DialerStringKey, slots: Parameters<typeof getDialerString>[2] = {}) =>
        getDialerString(lang, key, slots);
      const kind = cmd.kind;

      if (kind === 'who_is_calling') {
        const state = await getDialerState({ native: deps.native });
        if (!state.nativeAvailable) {
          return { status: 'unavailable', message: t('webOnlyNote') };
        }
        const call = state.currentCall;
        if (!call || call.state === 'idle' || call.state === 'disconnected') {
          return { status: 'done_locally', message: t('noActiveCall') };
        }
        return { status: 'done_locally', message: announceCallerText(call, lang) };
      }

      if (kind === 'get_missed_calls') {
        const res = await getDialerMissedCalls({ native: deps.native });
        if (!res.available) {
          return { status: 'unavailable', message: t('webOnlyNote') };
        }
        return { status: 'done_locally', message: missedCallsSummary(res.entries, lang) };
      }

      const control: Record<string, () => Promise<{ ok: boolean; code?: string }>> = {
        answer_call: () => answerIncomingCall({ native: deps.native }),
        reject_call: () => rejectIncomingCall({ native: deps.native }),
        end_call: () => endLiveCall({ native: deps.native }),
        hold_call: () => holdLiveCall({ native: deps.native }),
        resume_call: () => resumeLiveCall({ native: deps.native }),
        speaker_on: () => setCallSpeakerphone(true, { native: deps.native }),
        speaker_off: () => setCallSpeakerphone(false, { native: deps.native }),
        mute_call: () => setCallMuted(true, { native: deps.native }),
        unmute_call: () => setCallMuted(false, { native: deps.native }),
      };
      const noteKey: Record<string, DialerStringKey> = {
        answer_call: 'answeredNote',
        reject_call: 'rejectedNote',
        end_call: 'endedNote',
        hold_call: 'heldNote',
        resume_call: 'resumedNote',
        speaker_on: 'speakerOnNote',
        speaker_off: 'speakerOffNote',
        mute_call: 'mutedNote',
        unmute_call: 'unmutedNote',
      };
      const fn = control[kind];
      if (!fn) return { status: 'invalid', message: 'Not a dialer_control command.' };
      // No native dialer at all (web build): say so honestly and
      // point at the APK — the same note the two question kinds use.
      // (Patch §0 returns the plain refusal note here; the §F6 web
      // honesty test requires the APK mention on the web, and the
      // refusal note is still returned for every real native
      // refusal below — NOT_DEFAULT_DIALER, NO_RINGING_CALL, …)
      const state = await getDialerState({ native: deps.native });
      if (!state.nativeAvailable) {
        return { status: 'unavailable', message: t('webOnlyNote') };
      }
      const res = await fn();
      if (res.ok) return { status: 'done_locally', message: t(noteKey[kind]!) };
      // The control record widens the refusal code to string; the
      // native side only ever returns a DialerGateCode (or nothing).
      const code = (res.code ?? 'UNAVAILABLE') as DialerGateCode;
      return { status: 'unavailable', message: t(dialerRefusalKey(code) as DialerStringKey) };
    },
  };
}

/** Default instance — the one the coordinator registers (patch §2). */
export const dialerControlAction: ActionDefinition = createDialerControlAction();
