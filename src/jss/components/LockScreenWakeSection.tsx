// @ts-nocheck
/**
 * Lock-screen wake-up toggle (§AD Stream 1, 20 Nov 2026).
 *
 * The user-permission toggle Ali ordered: "Lock screen wake-up",
 * DEFAULT OFF. Turning it on keeps the agent listening in the
 * background (Android app only) and surfaces it on the lock screen
 * when it hears "Hey Ali". Turning it off stops the background service.
 * On-screen wake (while the app is open) works regardless of this toggle.
 *
 * Honesty built into the copy (not just docs):
 * - Web: the toggle saves the choice but the UI says plainly the web
 *   CANNOT wake on the lock screen — no browser can listen with the
 *   screen locked.
 * - Mic denied: honest refusal + guidance (open app settings), never a
 *   fake "listening" state.
 * - Battery optimisation: the exemption is offered with honest copy —
 *   Doze / OEM savers can kill the service otherwise, and exemption
 *   makes it less likely, not impossible.
 */
import { useEffect, useState } from 'react';
import { isNative } from '../modules/platform';
import { isJssNativeAvailable, jssNative } from '../modules/jss-native-bridge';
import {
  decideBackgroundWake,
  loadLockScreenWake,
  setLockScreenWake,
} from '../modules/wake-word/lock-screen-wake';

export interface LockScreenWakeSectionProps {
  /** Test seam: override the native bridge. */
  native?: typeof jssNative;
  /** Test seam: override platform detection. */
  nativePlatform?: boolean;
}

export default function LockScreenWakeSection({
  native,
  nativePlatform,
}: LockScreenWakeSectionProps) {
  const bridge = native ?? jssNative;
  const onNative = nativePlatform ?? isNative();
  const [enabled, setEnabled] = useState(() => loadLockScreenWake().enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [micGranted, setMicGranted] = useState<boolean | null>(null);
  const [batteryExempt, setBatteryExempt] = useState<boolean | null>(null);
  const [serviceRunning, setServiceRunning] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!isJssNativeAvailable() && !native) return;
    void (async () => {
      try {
        const caps = await bridge.getCapabilities();
        if (cancelled) return;
        setMicGranted(caps.hasMicrophonePermission);
        setBatteryExempt(caps.ignoringBatteryOptimizations);
        if (typeof caps.lockScreenWakeOptIn === 'boolean') {
          setEnabled(caps.lockScreenWakeOptIn);
        }
        const state = await bridge.getOffscreenListeningState();
        if (!cancelled) setServiceRunning(Boolean(state.running));
      } catch {
        // Capabilities unavailable — the toggle still works locally
        // (web), and the native error is shown when the user toggles.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bridge, native]);

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    // Persist the choice locally first — the toggle is the user's word.
    setLockScreenWake(next);
    setEnabled(next);
    if (!onNative || !isJssNativeAvailable()) {
      // Web: store the choice, say plainly it cannot wake here.
      setNotice(
        next
          ? 'Saved. Takes effect in the Android app (APK).'
          : 'Saved. Lock-screen wake is off.',
      );
      setBusy(false);
      return;
    }
    // Native: ask the decision function first so a refusal is honest.
    const decision = decideBackgroundWake({
      toggleOn: next,
      micGranted: micGranted ?? false,
      osMuted: false,
      isNative: true,
    });
    if (!decision.shouldStart && next) {
      setError(decision.guidance);
      setBusy(false);
      return;
    }
    try {
      const res = await bridge.setLockScreenWake(next);
      setServiceRunning(Boolean(res.running));
      setNotice(
        res.note ??
          (next ? 'Lock-screen wake is on.' : 'Lock-screen wake is off — background listening stopped.'),
      );
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(
        code === 'PERMISSION_NOT_GRANTED'
          ? 'Microphone permission is not granted. Allow the microphone in app settings, then turn lock-screen wake on again.'
          : code === 'OS_MUTED'
            ? 'The microphone is muted at OS level, so the background service would only hear silence. Un-mute first.'
            : e instanceof Error
              ? e.message
              : 'Lock-screen wake could not be changed. Try again.',
      );
    }
    setBusy(false);
  }

  async function requestBatteryExemption() {
    setBusy(true);
    setError(null);
    try {
      await bridge.requestIgnoreBatteryOptimizations();
      setNotice(
        'System screen opened — tap Allow to exempt the app from battery optimisation. The app cannot grant this itself.',
      );
      const state = await bridge.getBatteryOptimizationState();
      setBatteryExempt(state.ignoring);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the battery settings screen.');
    }
    setBusy(false);
  }

  async function openSettings() {
    try {
      await bridge.openAppSettings();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open app settings.');
    }
  }

  return (
    <section aria-label="Lock screen wake-up" data-testid="lock-screen-wake">
      <h2>Lock Screen Wake-Up</h2>
      <p>
        Keep listening in the background and wake on the lock screen — off by default, you choose.
      </p>
      {!onNative ? <p>The web app cannot wake on the lock screen — this choice takes effect in the Android app (APK).</p> : null}
      <label>
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(e) => void toggle(e.target.checked)}
        />{' '}
        Lock screen wake-up {enabled ? 'ON' : 'OFF'}
      </label>
      {onNative && serviceRunning !== null ? (
        <p>Background listening service: {serviceRunning ? 'running' : 'stopped'}.</p>
      ) : null}
      {onNative && micGranted === false ? (
        <p role="alert">
          Microphone permission is not granted — background listening cannot start.{' '}
          <button type="button" onClick={() => void openSettings()} disabled={busy}>
            Open app settings to allow the microphone
          </button>
        </p>
      ) : null}
      {onNative && enabled && batteryExempt === false ? (
        <div>
          <p>Battery optimisation can kill the background service. Exempting the app makes that much less likely.</p>
          <button type="button" onClick={() => void requestBatteryExemption()} disabled={busy}>
            Exempt the app from battery optimisation
          </button>
        </div>
      ) : null}
      {onNative && enabled && batteryExempt === true ? (
        <p>Battery optimisation exemption: granted.</p>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {busy ? <p>Saving…</p> : null}
    </section>
  );
}
