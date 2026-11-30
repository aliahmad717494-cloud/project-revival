// @ts-nocheck
/**
 * S3 — N8 Call voice controls (attend / cancel / busy) + G37 SMS fallback.
 *
 * APK-NATIVE-ONLY (both): the web cannot control OS calls and cannot
 * send SMS. The client DOES parse the voice phrases and replies
 * honestly ("needs the JSS app on your phone"), and calls the real
 * native bridge when it exists.
 *
 * Native bridge (S5, Android/Capacitor — `Capacitor.Plugins.JssNative`,
 * reached through the typed wrapper in `src/modules/jss-native-bridge.ts`,
 * NOT `window.JSSNATIVE`):
 *   jssNative.attendCall()        — attend / answer the ringing call
 *   jssNative.endCall()           — cancel / end the call
 *   jssNative.rejectCallAsBusy()  — reject as busy (no distinct busy-tone
 *                                   reject for a non-dialer app; the native
 *                                   layer ends the ringing call instead)
 *   jssNative.sendSms(phone, message, confirmed) — SMS, confirmed=true
 *                                   enforced natively, never silent sending
 * Web behaviour: `isNativeBridgeAvailable()` is false, the command is
 * parsed, and the reply is the honest APK-needed message. NEVER claim
 * a call was attended/cancelled or an SMS was sent from the web.
 */
import { jssNative, isJssNativeAvailable } from '../jss-native-bridge';

export type CallControlAction = 'attend' | 'cancel' | 'busy';

export function parseCallControlCommand(text: string): CallControlAction | null {
  const t = text.trim().toLowerCase();
  if (/^(attend|answer|pick up|pick)\s+(the\s+)?call/.test(t) || /call\s+(pick|attend|uthao|receive)/.test(t)) return 'attend';
  if (/^(cancel|cut|end|kaat)\s+(the\s+)?call/.test(t) || /call\s+(cancel|kaat|cut|end)/.test(t)) return 'cancel';
  if (/^(busy|reject)\s+(the\s+)?call/.test(t) || /call\s+(busy|reject|masroof)/.test(t)) return 'busy';
  return null;
}

/** True only inside the APK with the S5 JssNative plugin registered. */
export function isNativeBridgeAvailable(): boolean {
  return isJssNativeAvailable();
}

/**
 * Perform the call control through the native bridge (APK only).
 * Returns { ok: false } on the web or when the native call fails —
 * the caller must reply honestly in that case.
 */
export async function performCallControl(action: CallControlAction): Promise<{ ok: boolean; error?: string }> {
  if (!isJssNativeAvailable()) return { ok: false, error: 'native_unavailable' };
  try {
    if (action === 'attend') {
      const r = await jssNative.attendCall();
      return { ok: r.accepted === true };
    }
    if (action === 'cancel') {
      const r = await jssNative.endCall();
      return { ok: r.ended === true };
    }
    const r = await jssNative.rejectCallAsBusy();
    return { ok: r.rejected === true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function callControlReply(action: CallControlAction): string {
  if (isNativeBridgeAvailable()) return `Calling the phone app to ${action} the call…`;
  return `I can’t ${action} a phone call from the website — that needs the JSS app on your phone. Say it again in the app and it will ${action} the call.`;
}

export const SMS_FALLBACK_NOTE =
  'SMS fallback is APK-only: the website cannot send SMS. In the JSS phone app, when there is no internet the assistant answers by SMS instead.';

export interface SmsFallbackRequest {
  phone: string;
  text: string;
}

/** Web: always reports unavailable (honest). APK: S5 wires the native bridge. */
export function smsFallbackAvailable(): boolean {
  return isNativeBridgeAvailable();
}

/**
 * Send an SMS through the native bridge (APK only). `confirmed` is
 * always true — the native layer enforces confirmation and never
 * sends silently. Returns { ok: false } on the web.
 */
export async function sendSmsViaNative(phone: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (!isJssNativeAvailable()) return { ok: false, error: 'native_unavailable' };
  try {
    const r = await jssNative.sendSms(phone, text, true);
    return { ok: r.queued === true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
