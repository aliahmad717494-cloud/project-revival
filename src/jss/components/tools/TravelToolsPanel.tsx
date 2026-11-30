// @ts-nocheck
/**
 * Tools §AG Stream 2 — GPS, Speed & Travel panel (#9–18).
 *
 * Speedometer, running tracker, distance tracker, compass, altimeter,
 * GPS coordinates, trip meter, fuel efficiency, step counter, route
 * tracker. Every live reading comes from a real GPS fix / sensor;
 * without permission or hardware the panel says so — never a fake
 * number. Routes can be saved locally and synced to the server when
 * signed in (POST /api/v1/me/tools-s2/routes — coordinator mounts
 * the route; without it the panel reports the backend error honestly).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { authHeaders, readBody, type SectionProps } from '../_shared/SectionKit';
import {
  bearingToCompass, formatDistance, formatSpeed, fuelEfficiencyKmPerLitre,
  fuelEfficiencyLPer100km, speedToKmh, speedToMph,
} from '../../modules/actions/tools-s2-core';
import { toolsS2, ToolsS2Service, type GpsFix } from '../../modules/actions/tools-s2-service';
import { reserveS2ToolUse } from '../../modules/tools-s2/gate-client';
import { FeatureDisabledNotice, useFeatureVisibilityMap } from './s3-shared';

// D2 (item 1): same visible-list gating as TimeToolsPanel — a hidden
// tool renders only its heading + the honest "disabled by admin"
// notice, and reserve() refuses it as defence in depth. The Running /
// Distance / Trip card is one card for three tools (#13/#14/#15):
// it is blocked when ANY of the three is hidden, because Start
// reserves all three.
const TRAVEL_TOOL_KEYS = [
  'tool_speedometer', 'tool_gps_coordinates', 'tool_altimeter', 'tool_compass',
  'tool_running_tracker', 'tool_distance_tracker', 'tool_trip_meter',
  'tool_fuel_efficiency', 'tool_step_counter', 'tool_route_tracker',
] as const;

const TRAVEL_TOOL_LABELS: Record<string, string> = {
  tool_speedometer: 'GPS Speedometer',
  tool_gps_coordinates: 'GPS Coordinates',
  tool_altimeter: 'Altimeter',
  tool_compass: 'Digital Compass',
  tool_running_tracker: 'Running Tracker',
  tool_distance_tracker: 'Distance Tracker',
  tool_trip_meter: 'Trip Meter',
  tool_fuel_efficiency: 'Fuel Efficiency Calculator',
  tool_step_counter: 'Step Counter',
  tool_route_tracker: 'Route Tracker',
};

export function TravelToolsPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, userEmail, skipInitialLoad = false }: SectionProps) {
  // Stage C5: S2 tools finally pass through the Free-plan gate
  // (POST /api/v1/tools-s2/use, local fallback). One GPS fix serves
  // the Speedometer (#9) and Coordinates (#10), so one check counts
  // one use against each; one tracking session is the Running (#13),
  // Distance (#14) and Trip (#15) meter, so one start counts one use
  // against each of the three. Fuel (#16) is live-computed, so it
  // reserves ONE use the first time its inputs change in a visit.
  const [gateMessage, setGateMessage] = useState<string | null>(null);
  const visibility = useFeatureVisibilityMap(TRAVEL_TOOL_KEYS, TRAVEL_TOOL_LABELS, { fetchFn, baseUrl, userEmail, skipInitialLoad });
  const countedRef = useRef<Record<string, boolean>>({});
  const reserve = useCallback(async (key: string): Promise<boolean> => {
    if (visibility[key]?.blocked) { setGateMessage(visibility[key]?.message ?? null); return false; }
    const v = await reserveS2ToolUse(key, { fetchFn, baseUrl, csrfToken, userEmail });
    if (!v.allowed) { setGateMessage(v.message); return false; }
    return true;
  }, [fetchFn, baseUrl, csrfToken, userEmail, visibility]);
  const reserveOnce = useCallback((key: string) => {
    if (visibility[key]?.blocked) { setGateMessage(visibility[key]?.message ?? null); return; }
    if (countedRef.current[key]) return;
    countedRef.current[key] = true;
    void reserveS2ToolUse(key, { fetchFn, baseUrl, csrfToken, userEmail }).then((v) => {
      if (!v.allowed) setGateMessage(v.message);
    });
  }, [fetchFn, baseUrl, csrfToken, userEmail, visibility]);
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);
  const [distanceM, setDistanceM] = useState(0);
  const [points, setPoints] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [compassNote, setCompassNote] = useState<string | null>(null);
  const [steps, setSteps] = useState<number | null>(null);
  const [stepsNote, setStepsNote] = useState<string | null>(null);
  const [altNote, setAltNote] = useState<string | null>(null);
  const [fuelKm, setFuelKm] = useState('400');
  const [fuelL, setFuelL] = useState('25');
  const [routeLabel, setRouteLabel] = useState('My route');
  const [routeNote, setRouteNote] = useState<string | null>(null);
  const [savedRoutes, setSavedRoutes] = useState(() => toolsS2().listSavedRoutes());

  const refreshTrack = useCallback(() => {
    const s = toolsS2().gpsState;
    setTracking(s.active);
    setDistanceM(s.distanceM);
    setPoints(s.fixes.length);
    setStartedAt(s.startedAt);
  }, []);

  useEffect(() => {
    if (skipInitialLoad) return;
    const t = setInterval(refreshTrack, 1000);
    return () => clearInterval(t);
  }, [skipInitialLoad, refreshTrack]);

  // D2: if any of the three meter tools is hidden mid-session, stop
  // the tracking session — a disabled meter must not keep tracking.
  const meterBlocked =
    visibility['tool_running_tracker']?.blocked ||
    visibility['tool_distance_tracker']?.blocked ||
    visibility['tool_trip_meter']?.blocked;
  const meterBlockedMessage =
    visibility['tool_running_tracker']?.message ??
    visibility['tool_distance_tracker']?.message ??
    visibility['tool_trip_meter']?.message ?? null;
  useEffect(() => {
    if (meterBlocked) { toolsS2().stopTrack(); refreshTrack(); }
  }, [meterBlocked, refreshTrack]);

  const refreshFix = useCallback(async () => {
    setFixError(null);
    if (!(await reserve('tool_speedometer'))) return;
    if (!(await reserve('tool_gps_coordinates'))) return;
    const { fix: f, error } = await toolsS2().getCurrentFix();
    if (f) setFix(f);
    else setFixError(error);
  }, [reserve]);

  const refreshSteps = useCallback(async () => {
    if (!(await reserve('tool_step_counter'))) return;
    const r = await toolsS2().getStepCount();
    if (r.available && r.steps !== null) { setSteps(r.steps); setStepsNote(null); }
    else { setSteps(null); setStepsNote(r.reason); }
  }, [reserve]);

  const refreshAltitude = useCallback(async () => {
    if (!(await reserve('tool_altimeter'))) return;
    const svc = toolsS2();
    const { fix: f } = await svc.getCurrentFix();
    if (f) setFix(f);
    const baro = await svc.getPressureAltitude();
    if (baro.available && baro.altitudeM !== null) {
      setAltNote(`Barometric altitude ${Math.round(baro.altitudeM)} m (pressure ${baro.pressureHpa ?? '?'} hPa — approximate, mausam se farq aa sakta hai).`);
    } else if (f?.altitude !== null && f?.altitude !== undefined) {
      setAltNote(`GPS altitude ${Math.round(f.altitude)} m. ${baro.reason ?? ''}`);
    } else {
      setAltNote('Altitude nahi mili — GPS fix mein altitude nahi thi aur barometer available nahi hai.');
    }
  }, [reserve]);

  const startCompass = useCallback(async () => {
    if (!(await reserve('tool_compass'))) return;
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setCompassNote('Compass is browser mein available nahi hai — APK mein compass sensor se heading milti hai.');
      return;
    }
    const handler = (e: DeviceOrientationEvent) => {
      const h = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      if (typeof h === 'number') setHeading(h);
      else if (e.alpha !== null) setHeading(e.alpha);
    };
    window.addEventListener('deviceorientation', handler);
    setCompassNote('Compass sun raha hai — device ko ghumayen. (Band karne ke liye page dobara load karain.)');
    setTimeout(() => window.removeEventListener('deviceorientation', handler), 60000);
  }, [reserve]);

  const saveRoute = useCallback(async () => {
    if (toolsS2().gpsState.fixes.length < 2) { setRouteNote(`Route save nahi ho saki — kam az kam 2 GPS points chahiye (mile: ${toolsS2().gpsState.fixes.length}).`); return; }
    if (!(await reserve('tool_route_tracker'))) return;
    const saved = toolsS2().saveRoute(routeLabel);
    if (!saved.saved) { setRouteNote(`Route save nahi ho saki — kam az kam 2 GPS points chahiye (mile: ${saved.points}).`); return; }
    setSavedRoutes(toolsS2().listSavedRoutes());
    // Server sync (best effort — the route is already saved locally).
    try {
      const doFetch = fetchFn ?? fetch;
      const session = toolsS2().gpsState;
      const res = await doFetch(`${baseUrl}/me/tools-s2/routes`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ label: routeLabel, distanceM: session.distanceM, fixes: session.fixes }),
      });
      const body = await readBody(res);
      if (!res.ok) setRouteNote(`Route locally save ho gaya (${saved.points} points). Server sync nahi ho saka: ${body?.error?.message ?? `server answered ${res.status}`}.`);
      else setRouteNote(`Route save ho gaya — ${saved.points} points (local + server).`);
    } catch {
      setRouteNote(`Route locally save ho gaya (${saved.points} points). Server sync nahi ho saka — backend unavailable.`);
    }
  }, [baseUrl, csrfToken, fetchFn, routeLabel, reserve]);

  const startTracking = useCallback(async () => {
    if (!(await reserve('tool_running_tracker'))) return;
    if (!(await reserve('tool_distance_tracker'))) return;
    if (!(await reserve('tool_trip_meter'))) return;
    if (toolsS2().startTrack()) refreshTrack();
    else setFixError(toolsS2().gpsState.error);
  }, [reserve, refreshTrack]);

  const kpl = fuelEfficiencyKmPerLitre(parseFloat(fuelKm), parseFloat(fuelL));
  const l100 = fuelEfficiencyLPer100km(parseFloat(fuelKm), parseFloat(fuelL));
  const kmh = fix ? speedToKmh(fix.speedMps) : null;

  return (
    <section className="panel tools-s2-travel-panel" aria-label="GPS speed and travel tools">
      <h2>GPS, Speed &amp; Travel Tools</h2>
      <p className="hint-text">Live readings sirf real GPS / sensor se aati hain.</p>
      {gateMessage && <p role="alert">{gateMessage}</p>}

      <h3>GPS Speedometer</h3>
      {visibility['tool_speedometer']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_speedometer']!.message!} />
      ) : (
        <>
          <p aria-live="polite">{fix ? `Speed: ${formatSpeed(kmh)}${kmh !== null ? ` (${speedToMph(fix.speedMps)} mph)` : ' (device ne speed report nahi ki)'}` : 'No GPS fix yet.'}</p>
          <div className="row">
            <button type="button" onClick={() => void refreshFix()}>Check my speed</button>
          </div>
          {fixError && <p role="alert">{fixError}</p>}
        </>
      )}

      <h3>GPS Coordinates</h3>
      {visibility['tool_gps_coordinates']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_gps_coordinates']!.message!} />
      ) : (
        <p>{fix ? `${fix.latitude.toFixed(6)}, ${fix.longitude.toFixed(6)} (accuracy ±${fix.accuracyM ?? '?'} m)` : 'No fix yet — "Check my speed" dabayen.'}</p>
      )}

      <h3>Altimeter</h3>
      {visibility['tool_altimeter']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_altimeter']!.message!} />
      ) : (
        <>
          <p>{altNote ?? 'Altitude check nahi hui.'}</p>
          <button type="button" onClick={() => void refreshAltitude()}>Check altitude</button>
        </>
      )}

      <h3>Digital Compass</h3>
      {visibility['tool_compass']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_compass']!.message!} />
      ) : (
        <>
          <p aria-live="polite">{heading === null ? 'No heading yet.' : `${Math.round(heading)}° (${bearingToCompass(heading)})`}</p>
          <button type="button" onClick={() => void startCompass()}>Start compass</button>
          {compassNote && <p>{compassNote}</p>}
        </>
      )}

      <h3>Running / Distance / Trip Meter</h3>
      {meterBlocked ? (
        <FeatureDisabledNotice message={meterBlockedMessage ?? 'This tool is not available for you right now — the admin switched this feature off.'} />
      ) : (
        <>
          <p aria-live="polite">Distance: {formatDistance(distanceM)} · Points: {points}{startedAt !== null ? ` · Duration: ${ToolsS2Service.formatTripDuration(startedAt, Date.now())}` : ''}{tracking ? ' · Tracking…' : ''}</p>
          <div className="row">
            <button type="button" onClick={() => void startTracking()}>Start tracking</button>
            <button type="button" onClick={() => { toolsS2().stopTrack(); refreshTrack(); }}>Stop tracking</button>
          </div>
        </>
      )}

      <h3>Fuel Efficiency Calculator</h3>
      {visibility['tool_fuel_efficiency']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_fuel_efficiency']!.message!} />
      ) : (
        <div className="row">
          <input aria-label="Distance in km" value={fuelKm} onChange={(e) => { reserveOnce('tool_fuel_efficiency'); setFuelKm(e.target.value); }} inputMode="decimal" />
          <span>km on</span>
          <input aria-label="Fuel in litres" value={fuelL} onChange={(e) => { reserveOnce('tool_fuel_efficiency'); setFuelL(e.target.value); }} inputMode="decimal" />
          <span>litres</span>
          <span>{kpl === null || l100 === null ? 'Dono values 0 se zyada honi chahiye.' : `${kpl} km/l (${l100} L/100 km)`}</span>
        </div>
      )}

      <h3>Walking Step Counter</h3>
      {visibility['tool_step_counter']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_step_counter']!.message!} />
      ) : (
        <>
          <p>{steps !== null ? `Steps: ${steps} (Android step sensor, APK)` : 'Steps abhi nahi mile.'}</p>
          <button type="button" onClick={() => void refreshSteps()}>Check steps</button>
          {stepsNote && <p role="note">{stepsNote}</p>}
        </>
      )}

      <h3>Route Tracker</h3>
      {visibility['tool_route_tracker']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_route_tracker']!.message!} />
      ) : (
        <>
          <div className="row">
            <input aria-label="Route label" value={routeLabel} onChange={(e) => setRouteLabel(e.target.value)} />
            <button type="button" onClick={() => void saveRoute()}>Save route</button>
          </div>
          {routeNote && <p role="status">{routeNote}</p>}
          {savedRoutes.length === 0 ? <p>No saved routes yet.</p> : (
            <ul>{savedRoutes.map((r) => <li key={r.id}>{r.label} — {formatDistance(r.distanceM)}, {r.points} points</li>)}</ul>
          )}
        </>
      )}
    </section>
  );
}
