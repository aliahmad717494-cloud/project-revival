// @ts-nocheck
/**
 * Flight tracker panel — M1 (Big round, 18 Nov 2026; backlog §M M1).
 *
 *   POST /api/v1/flights/track { flightNumber: 'PK-301' } -> flight
 *        schedules/status (AviationStack) + live position (OpenSky).
 *
 * Honest rules: a ticket/PNR number does NOT identify a flight — the
 * flight number printed on the ticket is needed. ONE track per user
 * per day (server-enforced; a second track the same day is refused
 * with the limit message and makes no API call). The live map is an
 * OpenStreetMap embed centred on the live position (no key, no
 * library); when no live position is available the panel says so
 * plainly instead of showing a made-up position.
 */
import { useCallback, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface FlightTrackerPanelProps extends SectionProps {}

export function FlightTrackerPanel({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: FlightTrackerPanelProps) {
  void userEmail; // Identity comes from the signed-in session server-side.
  const [flightNumber, setFlightNumber] = useState('');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const track = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    const num = flightNumber.trim();
    if (!num) {
      setError('Flight number likhain — jaisay PK-301 (ticket/booking number se flight nahi milti).');
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await doFetch(`${baseUrl}/flights/track`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ flightNumber: num }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? body?.message ?? `Flight track nahi ho saki (server answered ${res.status}).`);
      } else {
        setResult(body);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn, flightNumber]);

  const live = result?.live ?? null;
  const mapSrc = live && typeof live.latitude === 'number' && typeof live.longitude === 'number'
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${live.longitude - 2}%2C${live.latitude - 1.5}%2C${live.longitude + 2}%2C${live.latitude + 1.5}&layer=mapnik&marker=${live.latitude}%2C${live.longitude}`
    : null;

  return (
    <section className="panel flight-tracker-panel" aria-label="Flight tracker">
      <h2>Flight Tracker</h2>
      <p className="hint-text">Flight number se track karain (jaisay PK-301).</p>
      <div className="row">
        <input
          type="text"
          value={flightNumber}
          onChange={(e) => setFlightNumber(e.target.value)}
          placeholder="Flight number — PK-301"
          aria-label="Flight number"
        />
        <button className="btn" onClick={() => void track()} disabled={loading}>
          {loading ? 'Tracking…' : 'Track karain'}
        </button>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {result && (
        <div className="flight-result">
          <p><strong>Flight {result.flight?.iata}</strong> ({result.flight?.airline}) — status: {result.flight?.status}</p>
          <p>{result.flight?.departure?.airport ?? ''} → {result.flight?.arrival?.airport ?? ''}</p>
          <p>Departure: {result.flight?.departure?.scheduled ?? '—'} — Arrival: {result.flight?.arrival?.scheduled ?? '—'}</p>
          {live ? (
            <>
              <p>
                Live position: {live.latitude}, {live.longitude}
                {live.country ? ` (${live.country} ke upar)` : ''}
                {live.altitude !== null && live.altitude !== undefined ? `, unchai ${Math.round(live.altitude)} m` : ''}
                {live.speed !== null && live.speed !== undefined ? `, speed ${Math.round(live.speed)} m/s` : ''}
                {live.heading !== null && live.heading !== undefined ? `, direction ${Math.round(live.heading)}°` : ''}
              </p>
              {mapSrc && (
                <iframe
                  title="Live flight position map"
                  src={mapSrc}
                  style={{ width: '100%', height: 280, border: 0 }}
                  loading="lazy"
                />
              )}
            </>
          ) : (
            <p className="hint-text">{result.liveNote ?? 'Live position abhi nahi mili — flight ADS-B coverage se bahar ho sakti hai.'}</p>
          )}
          <p className="hint-text">Sources: {(result.sources ?? []).join(', ')}</p>
        </div>
      )}
    </section>
  );
}

export default FlightTrackerPanel;
