// @ts-nocheck
/**
 * Startup permissions — first-run permission flow (§AL Stream 2, 21 Nov 2026;
 * reshaped §AM S6, 22 Nov 2026 to Ali's permission model).
 *
 * FIRST LAUNCH asks ONLY the basic set — microphone, camera,
 * notifications. Nothing else up front. Everything else (off-screen
 * wake, WhatsApp reading, contacts, location, SMS, battery exemption
 * and the rest) is optional and on-demand: each is requested only
 * when the user opens the feature that needs it, or from Settings →
 * Permissions (see PermissionsSection.tsx). The app keeps working
 * without any of them — Deny never blocks the app.
 *
 * TEXT CLEANUP RULE (Ali, 22 Nov 2026, binding): one-line rows —
 * option name + live state, tap the row to allow. No filler
 * paragraphs, no redundant explanations. State labels reflect the
 * REAL permission state, never a hardcoded "allowed":
 *   granted → "Already allowed" · denied → "Denied" ·
 *   not yet known / never asked → "Not asked yet".
 *
 * Behaviour:
 * - Native (APK with the JssNative plugin): mic + notification
 *   requests go through the bridge where a plugin method exists;
 *   camera goes through getUserMedia in the WebView (Capacitor
 *   bridges that to the Android CAMERA prompt). A missing method
 *   falls back to the web prompt below.
 * - Web: the standard browser prompts (getUserMedia,
 *   Notification.requestPermission).
 * - "Allow only this time" is kept in sessionStorage only — it is
 *   never written to localStorage, so the next launch asks again.
 * - Deny never blocks the app: the wizard continues, and the
 *   feature that needs the permission says so honestly when used.
 * - Skipping ("Skip for now") records the flow as decided so it does
 *   not nag on every launch; nothing is granted by skipping.
 * - Off-screen wake is NOT in this flow any more (§AM): it is
 *   optional, switched on from Settings → Permissions or the
 *   lock-screen wake toggle when the user wants it.
 */
import { useEffect, useState } from 'react';
import { isJssNativeAvailable, jssNative } from '../modules/jss-native-bridge';

export const STARTUP_PERMISSIONS_KEY = 'ali-ai-voice-agent.startup-permissions.v1';
export const STARTUP_PERMISSIONS_SESSION_KEY = 'ali-ai-voice-agent.startup-permissions.session.v1';

export type StartupPermissionChoice = 'allowed' | 'denied' | 'session';

/** Live permission state, read from the platform — never assumed. */
export type LivePermissionState = 'granted' | 'denied' | 'unknown';

/**
 * The one-line state label (cleanup rule): the granted/denied labels
 * are the mandated wording; "Not asked yet" is the honest label for
 * a state the platform has not reported (prompt / unknown).
 */
export function permissionStateLabel(state: LivePermissionState): string {
  if (state === 'granted') return 'Already allowed';
  if (state === 'denied') return 'Denied';
  return 'Not asked yet';
}

export interface StartupPermissionsState {
  mic: StartupPermissionChoice | null;
  camera: StartupPermissionChoice | null;
  notifications: StartupPermissionChoice | null;
  skipped: boolean;
  decidedAt: number | null;
}

export function loadStartupPermissions(): StartupPermissionsState {
  const empty: StartupPermissionsState = {
    mic: null,
    camera: null,
    notifications: null,
    skipped: false,
    decidedAt: null,
  };
  try {
    if (typeof localStorage === 'undefined') return empty;
    const raw = localStorage.getItem(STARTUP_PERMISSIONS_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<StartupPermissionsState> &
      Partial<{ offscreen: unknown; batteryGuidanceShown: unknown }>;
    if (!parsed || typeof parsed !== 'object') return empty;
    const choice = (v: unknown): StartupPermissionChoice | null =>
      v === 'allowed' || v === 'denied' || v === 'session' ? v : null;
    return {
      mic: choice(parsed.mic),
      // §AM: `camera` is new; `offscreen` / `batteryGuidanceShown`
      // from §AL-era stored states are ignored (those grants are
      // optional now — see PermissionsSection.tsx).
      camera: choice(parsed.camera),
      notifications: choice(parsed.notifications),
      skipped: parsed.skipped === true,
      decidedAt: typeof parsed.decidedAt === 'number' ? parsed.decidedAt : null,
    };
  } catch {
    return empty;
  }
}

/** True once the user finished (or skipped) this flow once. */
export function startupPermissionsDecided(): boolean {
  return loadStartupPermissions().decidedAt !== null;
}

function saveStartupPermissions(state: StartupPermissionsState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STARTUP_PERMISSIONS_KEY, JSON.stringify(state));
    }
  } catch {
    // Storage blocked — the in-memory flow still completes.
  }
}

function saveSessionChoice(key: 'mic' | 'camera' | 'notifications'): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${STARTUP_PERMISSIONS_SESSION_KEY}.${key}`, 'session');
    }
  } catch {
    // Session storage blocked — the choice still applies this launch.
  }
}

type RowId = 'mic' | 'camera' | 'notifications';

const ROWS: Array<{ id: RowId; title: string }> = [
  { id: 'mic', title: 'Microphone' },
  { id: 'camera', title: 'Camera' },
  { id: 'notifications', title: 'Notifications' },
];

const CHOICE_LABEL: Record<StartupPermissionChoice, string> = {
  allowed: 'Allowed',
  denied: 'Denied',
  session: 'Only this time',
};

/** Read the real state for one row from the platform. Never throws. */
async function detectLiveState(id: RowId): Promise<LivePermissionState> {
  try {
    if (id === 'notifications') {
      if (isJssNativeAvailable()) {
        const caps = await jssNative.getCapabilities();
        return caps.hasNotificationPermission ? 'granted' : 'denied';
      }
      if (typeof Notification !== 'undefined') {
        if (Notification.permission === 'granted') return 'granted';
        if (Notification.permission === 'denied') return 'denied';
        return 'unknown';
      }
      return 'unknown';
    }
    if (id === 'mic' && isJssNativeAvailable()) {
      const caps = await jssNative.getCapabilities();
      return caps.hasMicrophonePermission ? 'granted' : 'denied';
    }
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const perms = nav?.permissions;
    if (perms && typeof perms.query === 'function') {
      const name = id === 'mic' ? 'microphone' : 'camera';
      const res = await perms.query({ name: name as PermissionName });
      if (res.state === 'granted') return 'granted';
      if (res.state === 'denied') return 'denied';
      return 'unknown';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export default function StartupPermissions({ onComplete }: { onComplete: () => void }) {
  const [choices, setChoices] = useState<Record<RowId, StartupPermissionChoice | null>>(() => {
    const saved = loadStartupPermissions();
    return { mic: saved.mic, camera: saved.camera, notifications: saved.notifications };
  });
  const [live, setLive] = useState<Record<RowId, LivePermissionState>>({
    mic: 'unknown',
    camera: 'unknown',
    notifications: 'unknown',
  });
  const [busy, setBusy] = useState<RowId | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next: Record<RowId, LivePermissionState> = {
        mic: await detectLiveState('mic'),
        camera: await detectLiveState('camera'),
        notifications: await detectLiveState('notifications'),
      };
      if (!cancelled) setLive(next);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const allChosen = choices.mic !== null && choices.camera !== null && choices.notifications !== null;

  const choose = (id: RowId, choice: StartupPermissionChoice) => {
    setChoices((prev) => ({ ...prev, [id]: choice }));
    if (choice === 'session') saveSessionChoice(id);
  };

  const markLive = (id: RowId, state: LivePermissionState) =>
    setLive((prev) => ({ ...prev, [id]: state }));

  /** Request the real permission, then record the choice. */
  const requestAllow = async (id: RowId, sessionOnly: boolean) => {
    setBusy(id);
    setNote(null);
    try {
      if (id === 'mic') {
        if (isJssNativeAvailable()) {
          try {
            const res = await jssNative.requestMicrophonePermission();
            if (res.granted) {
              choose('mic', sessionOnly ? 'session' : 'allowed');
              markLive('mic', 'granted');
              return;
            }
            setNote('Microphone — Denied. Allow it later in app settings.');
            markLive('mic', 'denied');
            return;
          } catch {
            // No native method — fall through to the browser prompt.
          }
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          setNote('This browser cannot open a microphone. Tap-to-talk still needs one — try Chrome or Edge.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // The grant is what matters here; stop the tracks at once so
        // no microphone stays open after the permission screen.
        stream.getTracks().forEach((t) => t.stop());
        choose('mic', sessionOnly ? 'session' : 'allowed');
        markLive('mic', 'granted');
        return;
      }
      if (id === 'camera') {
        // Camera goes through getUserMedia on web AND in the APK
        // WebView (Capacitor bridges it to the Android CAMERA prompt).
        if (!navigator.mediaDevices?.getUserMedia) {
          setNote('This browser cannot open a camera.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
        choose('camera', sessionOnly ? 'session' : 'allowed');
        markLive('camera', 'granted');
        return;
      }
      // Notifications.
      if (isJssNativeAvailable()) {
        try {
          const res = await jssNative.requestNotificationPermission();
          if (res.granted) {
            choose('notifications', sessionOnly ? 'session' : 'allowed');
            markLive('notifications', 'granted');
            return;
          }
          setNote('Notifications — Denied. Allow them later in app settings.');
          markLive('notifications', 'denied');
          return;
        } catch {
          // No native method — fall through to the browser prompt.
        }
      }
      if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
        setNote('Notifications are not available in this browser.');
        return;
      }
      const result = await Notification.requestPermission();
      if (result === 'granted') {
        choose('notifications', sessionOnly ? 'session' : 'allowed');
        markLive('notifications', 'granted');
      } else {
        setNote('Notifications — Denied. Allow them later in browser site settings.');
        markLive('notifications', 'denied');
      }
      return;
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setNote(
        name === 'NotAllowedError'
          ? 'Permission was denied in the system prompt. Choose Deny to continue without it, or try again.'
          : 'That permission could not be requested right now. Choose Deny to continue without it, or try again.',
      );
    } finally {
      setBusy(null);
    }
  };

  const requestDeny = async (id: RowId) => {
    choose(id, 'denied');
    markLive(id, 'denied');
  };

  const finish = (skipped: boolean) => {
    saveStartupPermissions({
      mic: choices.mic,
      camera: choices.camera,
      notifications: choices.notifications,
      skipped,
      decidedAt: Date.now(),
    });
    onComplete();
  };

  return (
    <div className="setup-card" aria-label="Startup permissions">
      <h2>Permissions</h2>
      <p className="setup-desc">Only the basics now — the rest you switch on later in Settings → Permissions.</p>

      {ROWS.map((row) => {
        const choice = choices[row.id];
        const isBusy = busy === row.id;
        return (
          <div className="setup-step" key={row.id}>
            <div className="permission-row">
              <button
                type="button"
                className="permission-row-main"
                disabled={isBusy}
                onClick={() => void requestAllow(row.id, false)}
                aria-label={`${row.title} — ${permissionStateLabel(live[row.id])}. Tap to allow.`}
              >
                <strong>{row.title}</strong>
                <span>{permissionStateLabel(live[row.id])}</span>
              </button>
              <button
                type="button"
                className="link-btn"
                disabled={isBusy}
                onClick={() => void requestAllow(row.id, true)}
              >
                Only this time
              </button>
              <button
                type="button"
                className="link-btn"
                disabled={isBusy}
                onClick={() => void requestDeny(row.id)}
              >
                Deny
              </button>
            </div>
            {choice ? <p className="setup-desc">{CHOICE_LABEL[choice]}</p> : null}
          </div>
        );
      })}

      {note && <p className="error-banner" role="alert">{note}</p>}

      <div className="setup-actions">
        <button className="btn primary" disabled={!allChosen} onClick={() => finish(false)}>
          Continue
        </button>
        <button className="link-btn" onClick={() => finish(true)}>Skip for now</button>
      </div>
    </div>
  );
}
