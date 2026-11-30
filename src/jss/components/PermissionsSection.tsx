// @ts-nocheck
/**
 * Permissions — Settings section (§AM S6, 22 Nov 2026; Ali's
 * permission model, binding).
 *
 * First launch asks ONLY the basic set (microphone, camera,
 * notifications). EVERY other permission is optional and on-demand:
 * it is requested only when the user opens the feature that needs
 * it, or from here — one row per permission, with what it unlocks,
 * so the user switches each on as per their own work. The app keeps
 * working without any of them: every optional path degrades
 * gracefully (honest refusal, no crash, no dead end).
 *
 * TEXT CLEANUP RULE (Ali, 22 Nov 2026, binding): one-line rows —
 * option name + live state, tap the row to allow. No filler
 * paragraphs, no redundant explanations. State labels reflect the
 * REAL permission state, never a hardcoded "allowed":
 *   granted → "Already allowed" · denied → "Denied" ·
 *   not yet known / never asked → "Not asked yet".
 * Rows the platform exposes no state API for (exact alarms,
 * brightness) honestly show "Not asked yet" until the user acts.
 *
 * What taps do (all real requests, no fakes):
 * - Basic set: the same prompts as first launch (native bridge
 *   where one exists, getUserMedia / Notification.requestPermission
 *   otherwise).
 * - Off-screen wake: the lock-screen wake toggle — starting it
 *   needs the microphone and the user's explicit tap, exactly as
 *   LockScreenWakeSection does; turning it off stops the service.
 * - Notification access (WhatsApp reading): sets the in-app consent
 *   AND opens the system notification-access screen — the user
 *   enables JSS there; the app can never grant it itself.
 * - Accessibility scroll: sets the in-app scroll consent AND opens
 *   the system accessibility screen — same gate as the scroll
 *   feature itself.
 * - Everything else: the real native request method for that
 *   permission, or the app-settings screen where Android offers no
 *   direct request (exact alarms, brightness, answering calls).
 */
import { useEffect, useState } from 'react';
import { isJssNativeAvailable, jssNative } from '../modules/jss-native-bridge';
import { isNative } from '../modules/platform';
import { permissionStateLabel, type LivePermissionState } from './StartupPermissions';
import { defaultDialerNativePort, getDialerState } from '../dialer/dialer';
import {
  getWhatsAppNotificationState,
  openNotificationAccessSettings,
  setWhatsAppMessageConsentNative,
} from '../modules/whatsapp-message-sync';
import {
  defaultScrollNativePort,
  getScrollStatus,
  openAccessibilitySettings,
  setScrollConsent,
} from '../modules/scroll/scroll-service';
import {
  decideBackgroundWake,
  loadLockScreenWake,
  setLockScreenWake,
} from '../modules/wake-word/lock-screen-wake';

export interface PermissionsSectionProps {
  /** Test seam: override the native bridge. */
  native?: typeof jssNative;
  /** Test seam: override platform detection. */
  nativePlatform?: boolean;
}

type RowId =
  | 'mic'
  | 'camera'
  | 'notifications'
  | 'offscreen'
  | 'contacts'
  | 'callLog'
  | 'location'
  | 'sms'
  | 'notificationAccess'
  | 'scroll'
  | 'battery'
  | 'dialer'
  | 'dnd'
  | 'alarms'
  | 'brightness'
  | 'answerCalls';

interface RowDef {
  id: RowId;
  name: string;
  unlock: string;
  /** 'allow' = request the permission · 'toggle' = on/off switch · 'settings' = open app settings. */
  action: 'allow' | 'toggle' | 'settings';
  basic?: boolean;
}

const ROWS: RowDef[] = [
  { id: 'mic', name: 'Microphone', unlock: 'voice input', action: 'allow', basic: true },
  { id: 'camera', name: 'Camera', unlock: 'document scan · QR scan', action: 'allow', basic: true },
  { id: 'notifications', name: 'Notifications', unlock: 'reminders · calls', action: 'allow', basic: true },
  { id: 'offscreen', name: 'Off-screen wake', unlock: 'background “Hey Ali”', action: 'toggle' },
  { id: 'contacts', name: 'Contacts', unlock: 'caller names', action: 'allow' },
  { id: 'callLog', name: 'Call log', unlock: 'call history', action: 'allow' },
  { id: 'location', name: 'Location', unlock: 'GPS · trips · routes', action: 'allow' },
  { id: 'sms', name: 'SMS', unlock: 'confirmed texts', action: 'allow' },
  { id: 'notificationAccess', name: 'Notification access', unlock: 'read WhatsApp notifications', action: 'allow' },
  { id: 'scroll', name: 'Accessibility scroll', unlock: 'scroll other apps by voice', action: 'allow' },
  { id: 'battery', name: 'Battery exemption', unlock: 'background wake keeps running', action: 'allow' },
  { id: 'dialer', name: 'Default dialer', unlock: 'answer calls in JSS', action: 'allow' },
  { id: 'dnd', name: 'Do Not Disturb', unlock: 'silent mode', action: 'settings' },
  { id: 'alarms', name: 'Exact alarms', unlock: 'reminders ring on time', action: 'settings' },
  { id: 'brightness', name: 'Write settings', unlock: 'screen brightness', action: 'settings' },
  { id: 'answerCalls', name: 'Answer calls', unlock: 'answer ringing calls', action: 'settings' },
];

/** Minimal Capacitor shape for the JssDeviceTools plugin (brightness row). */
interface DeviceToolsPlugin {
  openWriteSettings?: () => Promise<{ opened: boolean }>;
}

function getDeviceToolsPlugin(): DeviceToolsPlugin | null {
  try {
    const cap = (globalThis as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
    const plugin = cap?.Plugins?.JssDeviceTools as DeviceToolsPlugin | undefined;
    return plugin ?? null;
  } catch {
    return null;
  }
}

/** One-shot browser permission query. Never throws; unknown when unreported. */
async function queryPermission(name: PermissionName): Promise<LivePermissionState> {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (!nav?.permissions || typeof nav.permissions.query !== 'function') return 'unknown';
    const res = await nav.permissions.query({ name });
    if (res.state === 'granted') return 'granted';
    if (res.state === 'denied') return 'denied';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

function requestMedia(kind: 'audio' | 'video'): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return Promise.resolve(false);
  }
  const constraints = kind === 'audio' ? { audio: true } : { video: true };
  return navigator.mediaDevices
    .getUserMedia(constraints)
    .then((stream) => {
      stream.getTracks().forEach((t) => t.stop());
      return true;
    })
    .catch(() => false);
}

export default function PermissionsSection({ native, nativePlatform }: PermissionsSectionProps) {
  const bridge = native ?? jssNative;
  const onNative = nativePlatform ?? isNative();
  const [states, setStates] = useState<Record<RowId, LivePermissionState>>(() =>
    Object.fromEntries(ROWS.map((r) => [r.id, 'unknown'])) as Record<RowId, LivePermissionState>,
  );
  const [offscreenOn, setOffscreenOn] = useState(() => loadLockScreenWake().enabled);
  const [busy, setBusy] = useState<RowId | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const setState = (id: RowId, state: LivePermissionState) =>
    setStates((prev) => ({ ...prev, [id]: state }));

  /** Read every row's real state. Never throws. */
  const refresh = async () => {
    const next: Record<RowId, LivePermissionState> = Object.fromEntries(
      ROWS.map((r) => [r.id, 'unknown']),
    ) as Record<RowId, LivePermissionState>;
    try {
      if (onNative && isJssNativeAvailable()) {
        try {
          const caps = await bridge.getCapabilities();
          next.mic = caps.hasMicrophonePermission ? 'granted' : 'denied';
          next.notifications = caps.hasNotificationPermission ? 'granted' : 'denied';
          next.sms = caps.hasSmsPermission ? 'granted' : 'denied';
          next.battery = caps.ignoringBatteryOptimizations ? 'granted' : 'denied';
          next.dialer = caps.isDefaultDialer ? 'granted' : 'denied';
          next.dnd = caps.dndAccessGranted ? 'granted' : 'denied';
          if (typeof caps.lockScreenWakeOptIn === 'boolean') {
            setOffscreenOn(caps.lockScreenWakeOptIn);
          }
        } catch {
          // Capabilities unavailable — rows stay "Not asked yet".
        }
        try {
          const d = await getDialerState();
          if (d.nativeAvailable) {
            next.contacts = d.hasReadContactsPermission ? 'granted' : 'denied';
            next.callLog = d.hasReadCallLogPermission ? 'granted' : 'denied';
            next.answerCalls = d.hasAnswerPermission ? 'granted' : 'denied';
            next.dialer = d.isDefaultDialer ? 'granted' : 'denied';
          }
        } catch {
          // Dialer state unavailable — rows stay as they are.
        }
      }
      // Web permission states (also answer in the APK WebView where supported).
      if (next.mic === 'unknown') next.mic = await queryPermission('microphone');
      if (next.camera === 'unknown') next.camera = await queryPermission('camera');
      if (next.location === 'unknown') next.location = await queryPermission('geolocation');
      if (next.notifications === 'unknown' && typeof Notification !== 'undefined') {
        if (Notification.permission === 'granted') next.notifications = 'granted';
        else if (Notification.permission === 'denied') next.notifications = 'denied';
      }
      try {
        const wa = await getWhatsAppNotificationState();
        next.notificationAccess =
          wa.notificationAccessGranted && wa.consentGranted ? 'granted' : 'denied';
      } catch {
        // WhatsApp state unavailable — row stays as it is.
      }
      try {
        const sc = await getScrollStatus();
        next.scroll = sc.enabled && sc.consentGranted ? 'granted' : 'denied';
      } catch {
        // Scroll state unavailable — row stays as it is.
      }
    } finally {
      setStates(next);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await refresh();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const labelFor = (row: RowDef): string => {
    if (row.id === 'offscreen') return offscreenOn ? 'On' : 'Off';
    return permissionStateLabel(states[row.id]);
  };

  const verbFor = (row: RowDef): string => {
    if (row.action === 'toggle') return offscreenOn ? 'Tap to turn off.' : 'Tap to turn on.';
    if (row.action === 'settings') return 'Tap to open settings.';
    return 'Tap to allow.';
  };

  /** One tap per row: the real request for that permission. */
  const act = async (row: RowDef) => {
    setBusy(row.id);
    setNote(null);
    try {
      switch (row.id) {
        case 'mic': {
          let granted = false;
          if (onNative && isJssNativeAvailable()) {
            try {
              granted = (await bridge.requestMicrophonePermission()).granted;
            } catch {
              granted = await requestMedia('audio');
            }
          } else {
            granted = await requestMedia('audio');
          }
          setState('mic', granted ? 'granted' : 'denied');
          setNote(granted ? 'Microphone — Already allowed.' : 'Microphone — Denied.');
          break;
        }
        case 'camera': {
          const granted = await requestMedia('video');
          setState('camera', granted ? 'granted' : 'denied');
          setNote(granted ? 'Camera — Already allowed.' : 'Camera — Denied.');
          break;
        }
        case 'notifications': {
          let granted = false;
          if (onNative && isJssNativeAvailable()) {
            try {
              granted = (await bridge.requestNotificationPermission()).granted;
            } catch {
              granted = false;
            }
          }
          if (!granted && typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
            granted = (await Notification.requestPermission()) === 'granted';
          }
          setState('notifications', granted ? 'granted' : 'denied');
          setNote(granted ? 'Notifications — Already allowed.' : 'Notifications — Denied.');
          break;
        }
        case 'offscreen': {
          const next = !offscreenOn;
          if (!next) {
            setLockScreenWake(false);
            setOffscreenOn(false);
            if (onNative && isJssNativeAvailable()) {
              try {
                await bridge.setLockScreenWake(false);
              } catch {
                // Local choice already saved; the service stop is best-effort.
              }
            }
            setNote('Off-screen wake — Off.');
            break;
          }
          if (onNative && isJssNativeAvailable()) {
            const decision = decideBackgroundWake({
              toggleOn: true,
              micGranted: states.mic === 'granted',
              osMuted: false,
              isNative: true,
            });
            if (!decision.shouldStart) {
              setNote(decision.guidance);
              break;
            }
            try {
              await bridge.setLockScreenWake(true);
              setLockScreenWake(true);
              setOffscreenOn(true);
              setNote('Off-screen wake — On.');
            } catch (e) {
              setNote(e instanceof Error ? e.message : 'Off-screen wake could not be turned on.');
            }
          } else {
            setLockScreenWake(true);
            setOffscreenOn(true);
            setNote('Saved. The web app cannot wake on the lock screen — this takes effect in the Android app (APK).');
          }
          break;
        }
        case 'contacts':
        case 'callLog': {
          const port = defaultDialerNativePort();
          if (!port) {
            setNote(`${row.name} needs the Android app (APK) — not available in this browser.`);
            break;
          }
          const res =
            row.id === 'contacts'
              ? await port.requestReadContactsPermission()
              : await port.requestReadCallLogPermission();
          setState(row.id, res.granted ? 'granted' : 'denied');
          setNote(`${row.name} — ${res.granted ? 'Already allowed.' : 'Denied.'}`);
          break;
        }
        case 'location': {
          const granted = await new Promise<boolean>((resolve) => {
            if (typeof navigator === 'undefined' || !navigator.geolocation) {
              resolve(false);
              return;
            }
            const timer = setTimeout(() => resolve(false), 10000);
            navigator.geolocation.getCurrentPosition(
              () => {
                clearTimeout(timer);
                resolve(true);
              },
              (err) => {
                clearTimeout(timer);
                void err;
                resolve(false);
              },
              { timeout: 9000 },
            );
          });
          setState('location', granted ? 'granted' : 'denied');
          setNote(granted ? 'Location — Already allowed.' : 'Location — Denied.');
          break;
        }
        case 'sms': {
          if (!onNative || !isJssNativeAvailable()) {
            setNote('SMS needs the Android app (APK) — not available in this browser.');
            break;
          }
          const res = await bridge.requestSmsPermission();
          setState('sms', res.granted ? 'granted' : 'denied');
          setNote(`SMS — ${res.granted ? 'Already allowed.' : 'Denied.'}`);
          break;
        }
        case 'notificationAccess': {
          const opened = await openNotificationAccessSettings();
          if (!opened) {
            // Web build: consent still applies to the in-app flag; the
            // system screen only exists in the APK.
            await setWhatsAppMessageConsentNative(true);
            setNote('Notification access needs the Android app (APK) — open Settings → Notifications → Notification access there.');
            break;
          }
          await setWhatsAppMessageConsentNative(true);
          await refresh();
          setNote('System screen opened — enable JSS under Notification access there.');
          break;
        }
        case 'scroll': {
          setScrollConsent(true);
          const port = defaultScrollNativePort();
          if (port) {
            try {
              await port.setConsent(true);
            } catch {
              // Local consent saved; the native mirror is best-effort.
            }
          }
          const opened = await openAccessibilitySettings();
          await refresh();
          setNote(
            opened
              ? 'System screen opened — enable JSS under Accessibility there.'
              : 'Accessibility settings need the Android app (APK).',
          );
          break;
        }
        case 'battery': {
          if (!onNative || !isJssNativeAvailable()) {
            setNote('Battery exemption needs the Android app (APK) — not available in this browser.');
            break;
          }
          await bridge.requestIgnoreBatteryOptimizations();
          const state = await bridge.getBatteryOptimizationState();
          setState('battery', state.ignoring ? 'granted' : 'denied');
          setNote('System screen opened — tap Allow to exempt the app.');
          break;
        }
        case 'dialer': {
          if (!onNative || !isJssNativeAvailable()) {
            setNote('Default dialer needs the Android app (APK) — not available in this browser.');
            break;
          }
          await bridge.requestDefaultDialerRole();
          await refresh();
          setNote('System screen opened — choose JSS as the default Phone app there.');
          break;
        }
        case 'dnd': {
          if (!onNative || !isJssNativeAvailable()) {
            setNote('Do Not Disturb needs the Android app (APK) — not available in this browser.');
            break;
          }
          await bridge.openDndSettings();
          setNote('System screen opened — allow Do Not Disturb access there.');
          break;
        }
        case 'alarms': {
          if (!onNative || !isJssNativeAvailable()) {
            setNote('Exact alarms are asked when you set your first reminder with an exact time.');
            break;
          }
          await bridge.openAppSettings();
          setNote('App settings opened — exact alarms are asked when you set your first reminder.');
          break;
        }
        case 'brightness': {
          const plugin = getDeviceToolsPlugin();
          if (!plugin?.openWriteSettings) {
            setNote('Screen brightness needs the Android app (APK) — asked when you change brightness there.');
            break;
          }
          await plugin.openWriteSettings();
          setNote('System screen opened — allow JSS to modify system settings there.');
          break;
        }
        case 'answerCalls': {
          if (!onNative || !isJssNativeAvailable()) {
            setNote('Answering calls needs the Android app (APK) — asked when you answer your first call.');
            break;
          }
          await bridge.openAppSettings();
          setNote('App settings opened — the permission is asked when you answer your first call.');
          break;
        }
      }
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'That permission could not be requested right now.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-testid="permissions-section" aria-label="Permissions">
      <h4>Permissions</h4>
      {ROWS.map((row) => (
        <div className="setup-step" key={row.id}>
          <div className="permission-row">
            <button
              type="button"
              className="permission-row-main"
              disabled={busy === row.id}
              onClick={() => void act(row)}
              aria-label={`${row.name} — ${labelFor(row)}. ${verbFor(row)}`}
            >
              <strong>{row.name}</strong>
              <span>{row.unlock}</span>
              <span>{labelFor(row)}</span>
            </button>
          </div>
        </div>
      ))}
      {note && <p className="notice notice-info" role="status">{note}</p>}
    </div>
  );
}
