// @ts-nocheck
/**
 * Off-screen wake-up opt-in (Stream 4, Master Final Build, §F9).
 *
 * The app MUST ask first: "kya aap off-screen wake-up rakhna chahte
 * hain?" and enable it ONLY on explicit opt-in. Answering Yes saves
 * `offscreen_wake: 1` through Stream 2's PUT /api/v1/me/settings;
 * answering No leaves it off (default 0).
 *
 * PLATFORM HONESTY: the actual wake — "Hey Ali" with the screen off —
 * is APK-side only. The web version can only store the opt-in; it
 * never claims the web app wakes off-screen.
 */
import { useState } from 'react';
import { UserApi } from '../modules/ai/settings-api';

export interface OffscreenWakeOptInProps {
  /** Current value (from GET /api/v1/me settings). Default OFF. */
  initialOn?: boolean;
  /** Test seam / override: save the value, return success or an error message. */
  onSave?: (value: boolean) => Promise<{ ok: boolean; error?: string }>;
  /** Test seam: fetch implementation for the default UserApi saver. */
  fetchFn?: typeof fetch;
}

export default function OffscreenWakeOptIn({
  initialOn = false,
  onSave,
  fetchFn,
}: OffscreenWakeOptInProps) {
  const [on, setOn] = useState(initialOn);
  const [asked, setAsked] = useState(initialOn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer(yes: boolean) {
    setBusy(true);
    setError(null);
    const save = onSave ?? (async (value: boolean) => {
      try {
        const api = new UserApi({ fetchFn });
        await api.updateSettings({ offscreen_wake: value });
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : 'Save nahi ho saka.' };
      }
    });
    const result = await save(yes);
    if (!result.ok) {
      setError(result.error ?? 'Setting save nahi ho saki.');
    } else {
      setOn(yes);
      setAsked(true);
    }
    setBusy(false);
  }

  return (
    <section aria-label="Off-screen wake-up" data-testid="offscreen-wake-optin">
      <h2>Off-Screen Wake-Up</h2>
      {!asked ? (
        <div>
          <p>
            Kya aap off-screen wake-up rakhna chahte hain?
          </p>
          <p>
            Note: off-screen wake-up APK mein chalta hai — web par sirf aap ki choice save hoti hai.
          </p>
          <button type="button" onClick={() => void answer(true)} disabled={busy}>
            Haan, on karain
          </button>
          <button type="button" onClick={() => void answer(false)} disabled={busy}>
            Nahi
          </button>
        </div>
      ) : (
        <p>
          Off-screen wake-up {on ? 'ON hai (APK mein).' : 'OFF hai.'}{' '}
          <button type="button" onClick={() => setAsked(false)} disabled={busy}>
            Change
          </button>
        </p>
      )}
      {busy ? <p>Saving…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
