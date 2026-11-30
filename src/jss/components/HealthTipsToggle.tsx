// @ts-nocheck
/**
 * Health tips toggle (Stream 4, Master Final Build, §F7 / #53 —
 * OPTIONAL feature).
 *
 * The client can turn health tips OFF if they want; default is ON.
 * The toggle lives in the client's own settings and saves through
 * Stream 2's PUT /api/v1/me/settings ({ health_tips }) via the
 * UserApi client. When the assistant is asked for a health tip while
 * the toggle is OFF, it answers honestly that tips are off and how to
 * turn them on (server/lib/assistant-actions.js).
 *
 * Tips are general wellness only — no medical claims — and every tip
 * carries a "not medical advice" disclaimer.
 */
import { useState } from 'react';
import { UserApi } from '../modules/ai/settings-api';

export interface HealthTipsToggleProps {
  /** Current value (from GET /api/v1/me settings). Default ON. */
  initialOn?: boolean;
  /** Test seam / override: save the value, return success or an error message. */
  onSave?: (value: boolean) => Promise<{ ok: boolean; error?: string }>;
  /** Test seam: fetch implementation for the default UserApi saver. */
  fetchFn?: typeof fetch;
}

export default function HealthTipsToggle({
  initialOn = true,
  onSave,
  fetchFn,
}: HealthTipsToggleProps) {
  const [on, setOn] = useState(initialOn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    const next = !on;
    setBusy(true);
    setError(null);
    const save = onSave ?? (async (value: boolean) => {
      try {
        const api = new UserApi({ fetchFn });
        await api.updateSettings({ health_tips: value });
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : 'Save nahi ho saka.' };
      }
    });
    const result = await save(next);
    if (!result.ok) {
      setError(result.error ?? 'Setting save nahi ho saki.');
    } else {
      setOn(next);
    }
    setBusy(false);
  }

  return (
    <section aria-label="Health tips" data-testid="health-tips-toggle">
      <h2>Health Tips</h2>
      <p>
        General wellness tips — sehat ke aam mashwaray. Ye medical advice
        nahi hai; kisi bhi sehat ki pareshani ke liye doctor se rabta
        karain.
      </p>
      <label>
        <input
          type="checkbox"
          checked={on}
          onChange={() => void toggle()}
          disabled={busy}
          aria-label="Health tips on or off"
        />
        {on ? 'Health tips ON — poochnay par tip milay gi.' : 'Health tips OFF — tip nahi milay gi.'}
      </label>
      {busy ? <p>Saving…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
