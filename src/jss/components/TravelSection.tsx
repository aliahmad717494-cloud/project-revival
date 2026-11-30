// @ts-nocheck
/**
 * Travel section (Track S4, H3-71,72,73,76,77,79,80; S2 contract).
 *
 * Real S2 routes (server/lib/travel.js — handle-style, wired in
 * server/lib/handlers.js):
 *
 *   GET /api/v1/visa/helper?country=        { ok, country, checklist: [strings], guaranteed: false, note, officialSourceHint }
 *   GET /api/v1/flights/track?flight=       single flight object { flight, status, departure, arrival, airline, note } — 503 needs_key without an AviationStack key
 *   GET /api/v1/travel/hajj-umrah           { ok, kind: 'static-guidance', note, umrahSteps, hajjSteps, packing, duas }
 *   GET /api/v1/emergency-numbers?country=  { ok, country, numbers: [{ number, service, use, source }], verifiedDate, note }
 *   GET /api/v1/outfit?city=                { ok, available, city, temperatureC, condition, windKmh, suggestions: [strings], source, fetchedDate }
 *   GET /api/v1/fuel-stations?lat=&lon=&radius=  { ok, available, source, fetchedDate, stations: [{ name, lat, lon, distanceKm }] }
 *   GET /api/v1/travel/survival-kit?lang=   { ok, lang, phrases: [{ en, translation }] }
 *
 * Each tile shows its source and honest state. Nothing is invented:
 * a visa is never guaranteed (checklist only); flight tracking without
 * a key says so; fuel stations need the browser's location (no live
 * fuel prices — locations only, via Overpass).
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { ReadPanel, type SectionProps } from './_shared/SectionKit';

export interface TravelSectionProps extends SectionProps {
  /**
   * INTEGRATION FIX (26 Nov 2026): the live NavigationPanel mounts
   * exactly once — in App.tsx's Navigation destination. TravelSection
   * used to render a second live panel, so two panels (two maps, two
   * local tracking states) shared one GPS singleton: starting tracking
   * in both ran two tick loops + duplicate route refreshes, and
   * stopping in one killed the other's watch. This tile now links to
   * the single Navigation destination instead. When no callback is
   * supplied (standalone/test render) the tile says so honestly and
   * mounts no panel.
   */
  onOpenNavigation?: () => void;
}

function FlightTrackerTile({ baseUrl = getApiBaseUrl(), fetchFn }: { baseUrl?: string; fetchFn?: typeof fetch }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  async function track() {
    const flight = query.trim();
    if (!flight) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/flights/track?flight=${encodeURIComponent(flight)}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body?.error?.message ?? body?.message ?? `Flight tracking answered ${res.status} — it needs a key from your admin.`);
        return;
      }
      setResult(body);
    } catch {
      setError('Flight tracking is unavailable right now (server unreachable).');
    } finally {
      setLoading(false);
    }
  }
  return (
    <div data-testid="travel-flights">
      <h3>Flight tracking</h3>
      <p>Flight tracking isn&rsquo;t available yet — it needs a key from your admin.</p>
      <label className="field">
        <span>Flight number</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="PK701" aria-label="Flight number" />
      </label>
      <button type="button" onClick={() => void track()} disabled={loading || !query.trim()}>Track flight</button>
      {loading && <p>Checking…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div>
          <p><strong>{result.flight}</strong> — {result.status ?? 'no status'}</p>
          {result.airline && <p>Airline: {result.airline}</p>}
          {result.departure && <p>Departure: {result.departure.airport ?? result.departure.iata ?? ''}{result.departure.scheduled ? ` — scheduled ${result.departure.scheduled}` : ''}{result.departure.estimated ? `, estimated ${result.departure.estimated}` : ''}{typeof result.departure.delayMinutes === 'number' ? ` (${result.departure.delayMinutes} min delay)` : ''}</p>}
          {result.arrival && <p>Arrival: {result.arrival.airport ?? result.arrival.iata ?? ''}{result.arrival.scheduled ? ` — scheduled ${result.arrival.scheduled}` : ''}{result.arrival.estimated ? `, estimated ${result.arrival.estimated}` : ''}</p>}
          {result.note && <p>{result.note}</p>}
          {result.sourceName && <p>Source: {result.sourceName}{result.fetchedDate ? ` (${result.fetchedDate})` : ''}</p>}
        </div>
      )}
    </div>
  );
}

function FuelStationsTile({ baseUrl = getApiBaseUrl(), fetchFn }: { baseUrl?: string; fetchFn?: typeof fetch }) {
  const [stations, setStations] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  function find() {
    if (!('geolocation' in navigator)) {
      setError('Your browser does not share location — fuel stations cannot be found without it.');
      return;
    }
    setLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const doFetch = fetchFn ?? fetch;
          const res = await doFetch(`${baseUrl}/fuel-stations?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}&radius=5000`);
          const body = await res.json().catch(() => ({}));
          if (!res.ok || body?.ok === false) {
            setError(body?.error?.message ?? body?.message ?? `Fuel-station search answered ${res.status}.`);
            setStations([]);
          } else {
            setStations(Array.isArray(body.stations) ? body.stations : []);
          }
        } catch {
          setError('Fuel-station search is unavailable right now (server unreachable).');
        } finally {
          setLoading(false);
          setSearched(true);
        }
      },
      () => {
        setLoading(false);
        setSearched(true);
        setError('Location permission was denied — fuel stations cannot be found without your location.');
      },
    );
  }
  return (
    <div data-testid="travel-fuel">
      <h3>Fuel-station finder</h3>
      <p>Nearby fuel stations from your location (Overpass — locations only, no live fuel prices).</p>
      <button type="button" onClick={find} disabled={loading}>Use my location</button>
      {loading && <p>Searching nearby…</p>}
      {error && <p role="alert">{error}</p>}
      {searched && !loading && !error && stations.length === 0 && <p>No fuel stations found nearby.</p>}
      {stations.length > 0 && (
        <ul>
          {stations.map((s: any, i: number) => (
            <li key={s.name ?? i}>{s.name}{typeof s.distanceKm === 'number' ? ` — ${s.distanceKm.toFixed(1)} km away` : ''}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TravelSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false, onOpenNavigation }: TravelSectionProps) {
  const email = userEmail ?? 'local@device.local';
  const shared = { userEmail: email, baseUrl, csrfToken, fetchFn, skipInitialLoad };
  return (
    <section aria-label="Travel" data-testid="travel-section">
      <h2>Travel</h2>
      <p>Visa help, flights, Hajj/Umrah, emergency numbers, outfits, fuel stations and a survival kit.</p>
      <ReadPanel {...shared} title="Visa helper" description="A checklist only — a visa is never guaranteed. Check the destination embassy for current rules." testId="travel-visa"
        url="/visa/helper" listKey="checklist" searchParam="country" searchLabel="Country" searchPlaceholder="Italy, Saudi Arabia, …"
        emptyText="No visa information for that country — the travel service may be unavailable."
        renderItem={(v: any) => String(v)} />
      <FlightTrackerTile baseUrl={baseUrl} fetchFn={fetchFn} />
      <ReadPanel {...shared} title="Umrah steps" description="Static guidance only — no live visa slots, flight or hotel prices. Check the official Nusuk / Saudi Ministry of Hajj and Umrah channels for current rules." testId="travel-hajj-umrah"
        url="/travel/hajj-umrah" listKey="umrahSteps"
        emptyText="Hajj/Umrah guide unavailable right now."
        renderItem={(g: any) => `${g.step}. ${g.title}: ${g.text}`} />
      <ReadPanel {...shared} title="Hajj steps" testId="travel-hajj"
        url="/travel/hajj-umrah" listKey="hajjSteps"
        emptyText="Hajj/Umrah guide unavailable right now."
        renderItem={(g: any) => `${g.step}. ${g.title}: ${g.text}`} />
      <ReadPanel {...shared} title="Packing list" testId="travel-hajj-packing"
        url="/travel/hajj-umrah" listKey="packing"
        emptyText="Packing list unavailable right now."
        renderItem={(p: any) => String(p)} />
      <ReadPanel {...shared} title="Duas" testId="travel-hajj-duas"
        url="/travel/hajj-umrah" listKey="duas"
        emptyText="Duas unavailable right now."
        renderItem={(d: any) => String(d)} />
      <ReadPanel {...shared} title="Emergency numbers" description="Verified numbers come from the server response only." testId="travel-emergency"
        url="/emergency-numbers" listKey="numbers" searchParam="country" searchLabel="Country" searchPlaceholder="e.g. Pakistan"
        emptyText="No emergency numbers for that country."
        renderItem={(n: any) => `${n.service}: ${n.number}${n.use ? ` — ${n.use}` : ''}${n.source ? ` (${n.source})` : ''}`} />
      <ReadPanel {...shared} title="Outfit suggestion" description="Based on the live weather for the city you enter (Open-Meteo)." testId="travel-outfit"
        url="/outfit" listKey="suggestions" searchParam="city" searchLabel="City" searchPlaceholder="Karachi"
        emptyText="No outfit suggestion — the weather service may be unavailable."
        renderItem={(s: any) => String(s)} />
      <FuelStationsTile baseUrl={baseUrl} fetchFn={fetchFn} />
      <div data-testid="travel-navigation">
        <h3>Live navigation</h3>
        <p>Hey Ali live GPS navigation — voice-first, with a live map, road route, speed and arrival time. Say “Hey Ali, take me to Lahore” or “Hey Ali, where am I?”.</p>
        {onOpenNavigation ? (
          <button type="button" data-testid="travel-open-navigation" onClick={onOpenNavigation}>Open live navigation</button>
        ) : (
          <p>Open it from the Navigation button in the dashboard — one live navigation panel, so tracking and the map never run twice.</p>
        )}
      </div>
      <ReadPanel {...shared} title="Survival kit" description="Essential travel phrases. Pronunciation is approximate (Roman script)." testId="travel-survival-kit"
        url="/travel/survival-kit" listKey="phrases"
        emptyText="Survival kit list unavailable right now."
        renderItem={(i: any) => `${i.en}${i.translation ? ` — ${i.translation}` : ''}`} />
    </section>
  );
}

export default TravelSection;
