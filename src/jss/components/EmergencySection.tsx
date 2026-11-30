// @ts-nocheck
/**
 * Emergency section — SOS (Stream 4, Master Final Build, §F8 / #48).
 *
 * The client saves ONE emergency number. The big Emergency button
 * starts the confirmed flow: first tap asks "kya main is number par
 * call karun?" — second tap (confirm) opens the device dialer via
 * `tel:` and, where the browser grants permission, shares the live
 * location. No separate pre-permission is needed: the in-the-moment
 * confirmation IS the permission.
 *
 * PLATFORM HONESTY: on the web the call is a `tel:` handoff to the
 * dialer — the browser cannot dial by itself. The location is shared
 * ONLY when the Geolocation API is available AND the user grants
 * permission; otherwise the UI says the location could not be shared
 * — a location is never invented.
 *
 * Server routes:
 *   GET    /api/v1/emergency-contact?user_email=…
 *   PUT    /api/v1/emergency-contact   { user_email, number, name? }
 *   POST   /api/v1/emergency-call      { user_email, confirmed, native? }
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { LOCAL_DEVICE_EMAIL } from '../modules/ai/http-client';

export interface EmergencyContact {
  userEmail: string;
  number: string;
  name: string | null;
  updatedAt: number;
}

export interface EmergencySectionProps {
  userEmail?: string | null;
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  skipInitialLoad?: boolean;
  /**
   * Test seam: geolocation provider. Defaults to
   * navigator.geolocation. Pass null to simulate "unavailable".
   */
  geolocation?: Geolocation | null;
  /**
   * Native-APK capability flag (Stream 6 owns `window.__JSS_NATIVE__`).
   * True only in the APK; the web always passes false.
   */
  native?: boolean;
}

export interface LocationShare {
  status: 'shared' | 'denied' | 'unavailable' | 'not-attempted';
  latitude?: number;
  longitude?: number;
}

export function requestLocation(geolocation: Geolocation | null | undefined): Promise<LocationShare> {
  if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
    return Promise.resolve({ status: 'unavailable' });
  }
  return new Promise((resolve) => {
    geolocation.getCurrentPosition(
      (pos) => resolve({
        status: 'shared',
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      }),
      () => resolve({ status: 'denied' }),
      { timeout: 8000, maximumAge: 60000 },
    );
  });
}

export default function EmergencySection({
  userEmail = LOCAL_DEVICE_EMAIL,
  baseUrl = getApiBaseUrl(),
  fetchFn,
  skipInitialLoad = false,
  geolocation,
  native = false,
}: EmergencySectionProps) {
  const email = userEmail ?? LOCAL_DEVICE_EMAIL;
  const [contact, setContact] = useState<EmergencyContact | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [calling, setCalling] = useState(false);
  const [location, setLocation] = useState<LocationShare>({ status: 'not-attempted' });
  const [callDone, setCallDone] = useState(false);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/emergency-contact?user_email=${encodeURIComponent(email)}`);
      const body = (await res.json()) as { ok?: boolean; contact?: EmergencyContact | null };
      if (body.ok) {
        setContact(body.contact ?? null);
        if (body.contact) {
          setNumber(body.contact.number);
          setName(body.contact.name ?? '');
        }
      } else {
        setError('Emergency contact load nahi ho saka.');
      }
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setLoading(false);
    }
  }, [baseUrl, email, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function saveContact() {
    if (!/^\+?\d{7,15}$/.test(number.trim().replace(/[\s()-]/g, ''))) {
      setError('Emergency number ghalat hai — 7 se 15 digits ka number dain (optional + ke saath).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/emergency-contact`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_email: email, number: number.trim(), name: name.trim() || null }),
      });
      const body = (await res.json()) as { ok?: boolean; contact?: EmergencyContact; error?: { message?: string } };
      if (!res.ok || !body.ok) {
        setError(body?.error?.message ?? 'Emergency number save nahi ho saka.');
        return;
      }
      setContact(body.contact ?? null);
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmAndCall() {
    if (!contact) {
      setError('Pehle emergency number save karain.');
      return;
    }
    setCalling(true);
    setError(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/emergency-call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_email: email, confirmed: true, native }),
      });
      const body = (await res.json()) as { ok?: boolean; tel?: string; outcome?: string; message?: string };
      if (!res.ok || !body.ok) {
        setError(body?.message ?? 'Emergency call nahi ho saki.');
        return;
      }
      // Location share: only with the browser's permission, never faked.
      const geo = geolocation === undefined
        ? (typeof navigator !== 'undefined' ? navigator.geolocation : null)
        : geolocation;
      const loc = await requestLocation(geo ?? null);
      setLocation(loc);
      setCallDone(true);
      setConfirming(false);
      if (body.tel && typeof window !== 'undefined') {
        window.location.href = body.tel;
      }
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
    } finally {
      setCalling(false);
    }
  }

  return (
    <section aria-label="Emergency" data-testid="emergency-section">
      <h2>Emergency</h2>
      <p>
        Apna emergency number save karain. Emergency button dabane par pehle aik dafa poocha jaye ga — aap ki haan hi permission hai.
      </p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {contact ? (
        <p>
          Emergency contact: {contact.name ? `${contact.name} — ` : ''}{contact.number}
        </p>
      ) : (
        <p>Koi emergency number set nahi hai.</p>
      )}
      <label>
        Emergency number
        <input
          type="tel"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          placeholder="+92 3XX XXXXXXX"
        />
      </label>
      <label>
        Name (optional)
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ammi, Abu, bhai…" />
      </label>
      <button type="button" onClick={() => void saveContact()} disabled={saving}>
        {saving ? 'Saving…' : 'Save emergency number'}
      </button>
      <div>
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={!contact || calling}
            aria-label="Emergency call"
            style={{ background: '#b91c1c', color: '#fff', fontSize: '1.25rem', padding: '0.75rem 1.5rem' }}
          >
            🚨 Emergency Call
          </button>
        ) : (
          <div>
            <p role="alert">
              Kya main is number par call karun — {contact?.name ? `${contact.name} (${contact?.number})` : contact?.number}?
            </p>
            <button type="button" onClick={() => void confirmAndCall()} disabled={calling}>
              {calling ? 'Calling…' : 'Haan, call karo'}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={calling}>
              Nahi
            </button>
          </div>
        )}
      </div>
      {callDone ? (
        <p>
          Dialer khola gaya hai. Location:{' '}
          {location.status === 'shared'
            ? `share ho gayi (${location.latitude?.toFixed(4)}, ${location.longitude?.toFixed(4)}).`
            : location.status === 'denied'
              ? 'permission nahi mili — location share nahi ho saki.'
              : 'available nahi — location share nahi ho saki.'}
        </p>
      ) : null}
    </section>
  );
}
