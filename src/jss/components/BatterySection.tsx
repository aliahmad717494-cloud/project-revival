// @ts-nocheck
/**
 * Battery section (Track S4, N3; Battery API owned by S3).
 *
 * Shows battery % + charging state from the browser Battery API
 * (navigator.getBattery) when the browser provides it, plus reminder
 * settings stored locally. HONESTY: the Battery API is unavailable in
 * some browsers — then this panel says so instead of guessing a level.
 */
import { useEffect, useState } from 'react';
import type { SectionProps } from './_shared/SectionKit';

export interface BatterySectionProps extends SectionProps {}

interface BatteryState { level: number | null; charging: boolean | null; }

declare global {
  interface Navigator {
    getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener: (t: string, f: () => void) => void }>;
  }
}

export function BatterySection({ skipInitialLoad = false }: BatterySectionProps) {
  const [battery, setBattery] = useState<BatteryState | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [remindBelow, setRemindBelow] = useState('20');
  const [remindCharging, setRemindCharging] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (skipInitialLoad) return;
    if (typeof navigator === 'undefined' || !navigator.getBattery) {
      setUnsupported(true);
      return;
    }
    let cancelled = false;
    navigator.getBattery().then((b) => {
      if (cancelled) return;
      const update = () => setBattery({ level: Math.round(b.level * 100), charging: b.charging });
      update();
      b.addEventListener('levelchange', update);
      b.addEventListener('chargingchange', update);
    }).catch(() => setUnsupported(true));
    return () => { cancelled = true; };
  }, [skipInitialLoad]);

  function saveReminders() {
    try {
      localStorage.setItem('ali-ai-voice-agent.battery-reminders.v1', JSON.stringify({ remindBelow, remindCharging }));
    } catch { /* storage unavailable */ }
    setSaved(true);
  }

  return (
    <section aria-label="Battery" data-testid="battery-section">
      <h2>Battery</h2>
      <p>Battery level and charging state from your device.</p>
      {unsupported ? (
        <p>Battery API unavailable in this browser — no battery level can be shown here.</p>
      ) : battery === null ? (
        <p>Loading battery…</p>
      ) : (
        <p>
          Battery: {battery.level ?? 'unknown'}% — {battery.charging ? 'charging' : 'not charging'}
          {battery.level !== null && Number(remindBelow) > 0 && battery.level <= Number(remindBelow) && !battery.charging
            ? ' — low battery reminder: charge soon.'
            : ''}
        </p>
      )}
      <h3>Low-battery reminder</h3>
      <label>
        Remind me below (%)
        <input type="number" value={remindBelow} onChange={(e) => setRemindBelow(e.target.value)} placeholder="20" />
      </label>
      <label>
        <input type="checkbox" checked={remindCharging} onChange={(e) => setRemindCharging(e.target.checked)} /> Remind only when not charging
      </label>
      <button type="button" onClick={saveReminders}>Save reminder settings</button>
      {saved ? <p>Saved. Reminder settings are stored on this device only.</p> : null}
    </section>
  );
}

export default BatterySection;
