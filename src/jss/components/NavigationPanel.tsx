// @ts-nocheck
/**
 * Hey Ali live GPS navigation panel (Master Upgrade, Phase 5 — Worker D).
 *
 * Default export `NavigationPanel`, no required props, self-contained:
 * it reads its own state, calls the navigation APIs + geolocation
 * internally. The Community worker mounts it in App.tsx; TravelSection
 * also renders it. Both instances share the navigation store + the
 * toolsS2 GPS singleton, so a voice-set destination shows up in every
 * mounted panel and tracking started in one is visible in the other.
 *
 * PERMISSION-FIRST: nothing asks for location on mount. Location is
 * requested only when the user taps "Use my location" / "Start
 * tracking" or speaks a navigation command, and live watchPosition
 * tracking runs ONLY while a tracking session is active AND permission
 * remains granted. "Stop tracking" (button + voice) ends it at once.
 * Location updates generally need an active page + browser permission
 * — stated in the UI, never hidden.
 *
 * PRIVACY (binding): location stays on this device while navigating.
 * The only requests that leave the device are the single place name
 * you search (geocode), the single current point + destination (route)
 * and the single point to name (reverse). No location history is sent
 * to the server; the optional trip-history consent only gates the
 * server-side navigation_sessions table (Backend worker) and defaults
 * to OFF.
 *
 * SAFETY: voice-first while driving — do not tap the screen while
 * driving; say "Hey Ali, where am I?", "Hey Ali, how far is my
 * destination?" or "Hey Ali, stop tracking my location" instead. No
 * distracting animations run during active navigation. Route times are
 * traffic-free estimates (no live traffic provider is connected).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { formatDistance } from '../modules/actions/tools-s2-core';
import { toolsS2, type GpsFix, type SpeedReport } from '../modules/actions/tools-s2-service';
import {
  estimateEta,
  fetchRoute,
  formatArrivalTime,
  geocodePlace,
  getNavigationState,
  reverseGeocode,
  setNavigationConsent,
  setNavigationDestination,
  setNavigationRoute,
  clearNavigation,
  subscribeNavigation,
  type EtaEstimate,
  type NavigationDestination,
  type RouteResult,
} from '../modules/actions/navigation';
import { NavigationMap } from './NavigationMap';

export interface NavigationPanelProps {
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

type PermissionState = 'unknown' | 'granted' | 'denied' | 'prompt' | 'unavailable';

function formatClock(ms: number | null): string {
  if (ms === null) return '—';
  try {
    return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  } catch {
    return '—';
  }
}

export function NavigationPanel({ fetchFn, baseUrl = getApiBaseUrl() }: NavigationPanelProps) {
  const doFetch = fetchFn ?? fetch;
  const [permission, setPermission] = useState<PermissionState>('unknown');
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);
  const [destinationQuery, setDestinationQuery] = useState('');
  const [destination, setDestination] = useState<NavigationDestination | null>(null);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [speed, setSpeed] = useState<SpeedReport | null>(null);
  const [eta, setEta] = useState<EtaEstimate | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const startedByPanel = useRef(false);
  const lastRouteRefreshAt = useRef(0);

  // FIXUP D1 + D2 (26 Nov 2026): the panel must mirror the SERVICE,
  // not just its own buttons. Voice actions and the panel share the
  // toolsS2() GPS singleton and the navigation store, so a voice-
  // started session / voice-set destination has to show here:
  // - tracking comes from toolsS2().gpsState.active (the panel's
  //   own Start/Stop still set it too; the tick effect below then
  //   runs for voice-started sessions as well).
  // - ETA is recomputed from the store route + current speed report
  //   on every store change, so a voice-set destination shows the
  //   same arrival time the voice reply gives.
  const syncFromStore = useCallback(() => {
    const state = getNavigationState();
    setDestination(state.destination);
    setRoute(state.route);
    setConsent(state.consentToStoreSession);
    if (state.destination) setDestinationQuery(state.destination.displayName);
    const svc = toolsS2();
    setTracking(svc.gpsState.active);
    if (state.route) {
      setEta(estimateEta(state.route.distanceM, state.route.durationS, svc.getSpeedReport(), Date.now()));
    } else {
      setEta(null);
    }
  }, []);

  useEffect(() => {
    syncFromStore();
    const unsub = subscribeNavigation(syncFromStore);
    return unsub;
  }, [syncFromStore]);

  useEffect(() => {
    // FIXUP D3 (26 Nov 2026): stop ANY active tracking session on
    // unmount, not only panel-started ones. The voice reply promises
    // tracking runs only "while this page is open", and this panel is
    // the single mounted instance (App.tsx) and the visible session
    // owner — a voice-started session left running after the panel
    // unmounts would be an invisible leaked watch. The voice action
    // restarts tracking on the next command.
    // Justification: unmount = leaving the page; the promise in the
    // voice reply ("while this page is open") is what the code now
    // honours, and the comment previously claimed this while the
    // code did the opposite.
    return () => {
      if (toolsS2().gpsState.active) {
        toolsS2().stopTrack();
      }
      startedByPanel.current = false;
    };
  }, []);

  const refreshRoute = useCallback(async (from: GpsFix, dest: NavigationDestination) => {
    const routed = await fetchRoute(
      { lat: from.latitude, lon: from.longitude },
      { lat: dest.lat, lon: dest.lon },
      { fetchFn: doFetch, baseUrl },
    );
    if (!routed.ok) {
      setError('The route lookup is unavailable right now (server unreachable). Your destination is saved — try again.');
      return null;
    }
    setNavigationRoute(routed.result);
    setRoute(routed.result);
    lastRouteRefreshAt.current = Date.now();
    return routed.result;
  }, [doFetch, baseUrl]);

  const refreshEta = useCallback((currentRoute: RouteResult | null, speedReport: SpeedReport | null) => {
    if (!currentRoute || !speedReport) { setEta(null); return; }
    setEta(estimateEta(currentRoute.distanceM, currentRoute.durationS, speedReport, Date.now()));
  }, []);

  // Live tick while tracking: fresh fix + speed from the GPS session,
  // route + ETA refreshed (route at most every 30 s).
  useEffect(() => {
    if (!tracking) return;
    const tick = () => {
      const svc = toolsS2();
      const latest = svc.lastFix;
      if (latest) setFix(latest);
      const report = svc.getSpeedReport();
      setSpeed(report);
      const state = getNavigationState();
      if (state.destination && latest && Date.now() - lastRouteRefreshAt.current > 30000) {
        void refreshRoute(latest, state.destination).then((r) => refreshEta(r, report));
      } else {
        refreshEta(state.route, report);
      }
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }, [tracking, refreshRoute, refreshEta]);

  async function locate(): Promise<GpsFix | null> {
    setError(null);
    const perm = await toolsS2().queryLocationPermission();
    setPermission(perm);
    if (perm === 'denied') {
      setError('Location permission is denied — allow location in the browser / app settings to use navigation.');
      return null;
    }
    const { fix: next, error: fixError } = await toolsS2().getCurrentFix();
    if (!next) {
      setError(fixError ?? 'GPS fix nahi mila.');
      return null;
    }
    setFix(next);
    setSpeed(toolsS2().getSpeedReport());
    const reversed = await reverseGeocode(next.latitude, next.longitude, { fetchFn: doFetch, baseUrl });
    setPlaceName(reversed.ok ? reversed.displayName : null);
    return next;
  }

  async function handleLocate(): Promise<void> {
    setBusy(true);
    try { await locate(); } finally { setBusy(false); }
  }

  async function handleStartTracking(): Promise<void> {
    setError(null);
    const perm = await toolsS2().queryLocationPermission();
    setPermission(perm);
    if (perm === 'denied') {
      setError('Location permission is denied — allow location in the browser / app settings to start tracking.');
      return;
    }
    const svc = toolsS2();
    if (!svc.startTrack()) {
      setError(svc.gpsState.error ?? 'Geolocation is not available on this device/browser.');
      return;
    }
    // The watch can error synchronously (permission revoked between
    // the check and the watch) — never claim tracking then.
    if (svc.gpsState.error) {
      setError(svc.gpsState.error);
      svc.stopTrack();
      return;
    }
    startedByPanel.current = true;
    setTracking(true);
    const current = svc.lastFix ?? (await locate());
    if (current) {
      setFix(current);
      setSpeed(svc.getSpeedReport());
      const state = getNavigationState();
      if (state.destination) {
        const r = await refreshRoute(current, state.destination);
        refreshEta(r, svc.getSpeedReport());
      }
    }
  }

  function handleStopTracking(): void {
    toolsS2().stopTrack();
    startedByPanel.current = false;
    setTracking(false);
    setSpeed(toolsS2().getSpeedReport());
  }

  async function handleSetDestination(): Promise<void> {
    const query = destinationQuery.trim();
    if (!query) {
      setError('Type a place name, city or full address first — or tap the map to pick a destination.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const geocoded = await geocodePlace(query, { fetchFn: doFetch, baseUrl });
      if (!geocoded.ok) {
        if (geocoded.error === 'place_not_found') {
          setError(`I could not find a place called "${query}" — please check the spelling or try the city name. I never guess coordinates.`);
        } else {
          setError('The place lookup is unavailable right now (server unreachable). Please try again.');
        }
        return;
      }
      const dest: NavigationDestination = {
        query, lat: geocoded.result.lat, lon: geocoded.result.lon, displayName: geocoded.result.displayName,
      };
      setNavigationDestination(dest);
      setDestination(dest);
      const current = fix ?? (await locate());
      if (current) {
        const r = await refreshRoute(current, dest);
        refreshEta(r, toolsS2().getSpeedReport());
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleMapSelect(coords: { lat: number; lon: number }): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const reversed = await reverseGeocode(coords.lat, coords.lon, { fetchFn: doFetch, baseUrl });
      const dest: NavigationDestination = {
        query: reversed.ok ? reversed.displayName : `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
        lat: coords.lat, lon: coords.lon,
        displayName: reversed.ok ? reversed.displayName : `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
      };
      setNavigationDestination(dest);
      setDestination(dest);
      setDestinationQuery(dest.displayName);
      const current = fix ?? (await locate());
      if (current) {
        const r = await refreshRoute(current, dest);
        refreshEta(r, toolsS2().getSpeedReport());
      }
    } finally {
      setBusy(false);
    }
  }

  function handleClearDestination(): void {
    clearNavigation();
    setDestination(null);
    setRoute(null);
    setEta(null);
    setDestinationQuery('');
  }

  function handleConsentChange(checked: boolean): void {
    setNavigationConsent(checked);
    setConsent(checked);
  }

  const speedText = !speed
    ? 'Speed: — (no GPS reading yet)'
    : speed.status === 'unavailable'
      ? `Speed: unavailable — ${speed.reason ?? 'no GPS speed reading yet.'}`
      : speed.status === 'unreliable'
        ? `Speed: unreliable — ${speed.reason ?? 'poor GPS accuracy.'}`
        : `Speed: ${speed.currentKmh ?? 0} km/h (average ${speed.averageKmh ?? '—'} km/h, maximum ${speed.maxKmh ?? '—'} km/h)`;

  return (
    <section aria-label="Live navigation" data-testid="navigation-panel">
      <h2>Live navigation</h2>
      <p>Voice-first navigation with live GPS. Driving? Don&rsquo;t tap the screen — say &ldquo;Hey Ali, where am I?&rdquo;, &ldquo;Hey Ali, how far is my destination?&rdquo; or &ldquo;Hey Ali, stop tracking my location&rdquo; instead.</p>
      <p data-testid="navigation-privacy-note">
        Privacy: your location stays on this device while you navigate. Only the place name you search, and your
        current point + destination when you ask for a route, are sent to the server — no location history is sent
        or stored by default. Location updates need an active page and browser permission.
      </p>
      <p data-testid="navigation-traffic-note">Route times are traffic-free estimates — no live traffic provider is connected.</p>

      <div data-testid="navigation-status">
        <p>Location permission: {permission === 'unknown' ? 'not checked yet — tap “Use my location” or “Start tracking” to ask' : permission}</p>
        <p>Tracking: {tracking ? 'active — your live position is being followed' : 'off'}</p>
        {placeName && <p data-testid="navigation-place-name">You are near: {placeName}</p>}
        {fix && (
          <p data-testid="navigation-position">
            Position: {fix.latitude.toFixed(5)}, {fix.longitude.toFixed(5)} (accuracy ±{fix.accuracyM ?? '?'} m, last update {formatClock(fix.timestamp)})
          </p>
        )}
        <p data-testid="navigation-speed">{speedText}</p>
        {speed && speed.status === 'ok' && speed.reason && <p>{speed.reason}</p>}
      </div>

      <div>
        <button type="button" data-testid="nav-locate" onClick={() => void handleLocate()} disabled={busy}>Use my location</button>
        {!tracking && (
          <button type="button" data-testid="nav-start-tracking" onClick={() => void handleStartTracking()} disabled={busy}>Start tracking</button>
        )}
        {tracking && (
          <button type="button" data-testid="nav-stop-tracking" onClick={handleStopTracking}>Stop tracking</button>
        )}
      </div>

      <div>
        <label>
          <span>Destination</span>
          <input
            data-testid="nav-destination-input"
            aria-label="Destination"
            value={destinationQuery}
            onChange={(e) => setDestinationQuery(e.target.value)}
            placeholder="Place name, city or full address"
          />
        </label>
        <button type="button" data-testid="nav-set-destination" onClick={() => void handleSetDestination()} disabled={busy || !destinationQuery.trim()}>
          Find route
        </button>
        {destination && (
          <button type="button" data-testid="nav-clear-destination" onClick={handleClearDestination}>Clear destination</button>
        )}
      </div>

      {destination && (
        <p data-testid="navigation-destination">Destination: {destination.displayName}</p>
      )}
      {route && (
        <div data-testid="navigation-route">
          <p>Remaining road distance: {formatDistance(route.distanceM)}</p>
          <p>Estimated travel time: {Math.round(route.durationS / 60)} minutes (traffic-free)</p>
          {eta && eta.etaAtMs !== null ? (
            <p data-testid="navigation-eta">Estimated arrival: {formatArrivalTime(eta.etaAtMs)} ({eta.basis === 'measured-speed' ? 'from your measured speed' : 'routing-service estimate'})</p>
          ) : (
            <p data-testid="navigation-eta">Estimated arrival: unavailable — {eta?.reason ?? 'no route estimate and no reliable measured speed.'}</p>
          )}
        </div>
      )}

      <NavigationMap
        position={fix ? { latitude: fix.latitude, longitude: fix.longitude } : null}
        destination={destination ? { lat: destination.lat, lon: destination.lon } : null}
        routeGeometry={route?.geometry.coordinates ?? null}
        tracking={tracking}
        onSelectDestination={(coords) => void handleMapSelect(coords)}
      />

      <label>
        <input
          type="checkbox"
          data-testid="nav-consent-trip-history"
          checked={consent}
          onChange={(e) => handleConsentChange(e.target.checked)}
        />
        <span>Save this trip (optional) — keeps the trip on the server with the retention you can see in Settings, and you can delete it. Off by default; nothing is stored unless you tick this.</span>
      </label>

      {error && <p role="alert" data-testid="navigation-error">{error}</p>}
    </section>
  );
}

export default NavigationPanel;
