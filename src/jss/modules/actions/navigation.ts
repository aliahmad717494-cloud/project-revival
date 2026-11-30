// @ts-nocheck
/**
 * Hey Ali live GPS navigation — API client, ETA estimator, shared
 * state and voice actions (Master Upgrade, Phase 5 — Worker D).
 *
 * SERVER CONTRACT (Backend worker implements it; this client builds
 * against it exactly — see the task contract):
 *   POST /api/v1/navigation/geocode {query} → 200 {lat, lon, displayName}
 *     or 404 {error:'place_not_found'} — never guessed coordinates.
 *   POST /api/v1/navigation/route {from:{lat,lon}, to:{lat,lon}} →
 *     200 {distanceM, durationS, geometry} (GeoJSON LineString;
 *     ROAD distance, never straight-line).
 *   GET  /api/v1/navigation/reverse?lat=&lon= → 200 {displayName} or 404.
 *   All behind auth + rate limits; server-side proxies (Nominatim
 *   ≤1 req/sec, OSRM). No traffic data — every ETA shown is labelled
 *   "traffic-free".
 *
 * PRIVACY (binding): the client NEVER sends location history to the
 * server. A geocode call sends only the place name the user typed or
 * spoke; a route call sends only the single current point + the
 * single destination point that route needs; a reverse call sends
 * only the single point to name. No fixes array, no track, no
 * background upload. Trip history is optional, consent-gated, and
 * lives in the server `navigation_sessions` table (Backend worker) —
 * this client sends nothing there unless the user ticks the consent
 * box in NavigationPanel.
 *
 * LIVE DATA ONLY: every action message is built from a real GPS fix
 * and a real server answer. Unknown place → "not found", never
 * guessed coordinates. No fix / no permission → `unavailable` +
 * reason. Speed comes from toolsS2().getSpeedReport() (real GPS
 * speed, smoothed — see tools-s2-service.ts), never a hardcoded or
 * random estimate. The Heed wake threshold (0.75) and D2 gate
 * (2.153 dB) are untouched by this module.
 *
 * Native Android location + background tracking are DOCUMENTED ONLY
 * in this round (no APK rebuild authorized) — see
 * ~/workspace/verify-logs/master-upgrade/navigation/ANDROID-NOTES.md
 * (written by this worker).
 */
import { getApiBaseUrl } from '../config';
import { getUserCsrfToken } from '../ai/settings-api';
import { formatDistance } from './tools-s2-core';
import { toolsS2, type GpsFix, type SpeedReport } from './tools-s2-service';
import type { ParsedCommand } from '../command-engine/parser';
import type { ActionContext, ActionDefinition, ActionOutcome } from './types';

export interface NavCoords { lat: number; lon: number }
export interface GeocodeResult { lat: number; lon: number; displayName: string }
export interface RouteResult {
  distanceM: number;
  durationS: number;
  geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
}
export interface NavigationDestination {
  query: string;
  lat: number;
  lon: number;
  displayName: string;
}
export interface NavigationState {
  destination: NavigationDestination | null;
  route: RouteResult | null;
  /** Optional trip-history consent (server sessions only). Default off. */
  consentToStoreSession: boolean;
}

export type GeocodeOutcome =
  | { ok: true; result: GeocodeResult }
  | { ok: false; error: 'place_not_found' | 'server_error' | 'unreachable'; status?: number };

export type RouteOutcome =
  | { ok: true; result: RouteResult }
  | { ok: false; error: 'server_error' | 'unreachable'; status?: number };

export type ReverseOutcome =
  | { ok: true; displayName: string }
  | { ok: false; error: 'place_not_found' | 'server_error' | 'unreachable'; status?: number };

export interface NavigationClientOpts {
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** CSRF token for the POST proxies (geocode/route). When omitted the
   * signed-in user's token is used (INTEGRATION FIX 26 Nov 2026: the
   * client sent no token, so every geocode/route call failed with 403
   * csrf_failed in the real browser — Worker D only verified with
   * mocked fetch, where no CSRF is enforced). */
  csrfToken?: string;
}

function clientFetch(opts: NavigationClientOpts): typeof fetch {
  return opts.fetchFn ?? fetch;
}

function clientBase(opts: NavigationClientOpts): string {
  return opts.baseUrl ?? getApiBaseUrl();
}

/** Headers for the POST proxies: the server requires the user CSRF
 * token on mutations (see server/lib/navigation-routes.js). */
function navHeaders(opts: NavigationClientOpts): Record<string, string> {
  const token = opts.csrfToken ?? getUserCsrfToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['X-CSRF-Token'] = token;
  return headers;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const body = (await res.json()) as unknown;
    return (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Place name → coordinates via the server geocode proxy. Never guesses. */
export async function geocodePlace(query: string, opts: NavigationClientOpts = {}): Promise<GeocodeOutcome> {
  const q = query.trim();
  if (!q) return { ok: false, error: 'place_not_found' };
  let res: Response;
  try {
    res = await clientFetch(opts)(`${clientBase(opts)}/navigation/geocode`, {
      method: 'POST',
      headers: navHeaders(opts),
      body: JSON.stringify({ query: q }),
    });
  } catch {
    return { ok: false, error: 'unreachable' };
  }
  if (res.status === 404) return { ok: false, error: 'place_not_found', status: 404 };
  if (!res.ok) return { ok: false, error: 'server_error', status: res.status };
  const body = await readJson(res);
  if (!isFiniteNumber(body.lat) || !isFiniteNumber(body.lon)) return { ok: false, error: 'server_error', status: res.status };
  return { ok: true, result: { lat: body.lat, lon: body.lon, displayName: typeof body.displayName === 'string' ? body.displayName : q } };
}

/** Road route between two single points via the server routing proxy. */
export async function fetchRoute(from: NavCoords, to: NavCoords, opts: NavigationClientOpts = {}): Promise<RouteOutcome> {
  let res: Response;
  try {
    res = await clientFetch(opts)(`${clientBase(opts)}/navigation/route`, {
      method: 'POST',
      headers: navHeaders(opts),
      body: JSON.stringify({ from: { lat: from.lat, lon: from.lon }, to: { lat: to.lat, lon: to.lon } }),
    });
  } catch {
    return { ok: false, error: 'unreachable' };
  }
  if (!res.ok) return { ok: false, error: 'server_error', status: res.status };
  const body = await readJson(res);
  const geometry = body.geometry as { type?: unknown; coordinates?: unknown } | undefined;
  if (!isFiniteNumber(body.distanceM) || !isFiniteNumber(body.durationS)
    || geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates)) {
    return { ok: false, error: 'server_error', status: res.status };
  }
  return {
    ok: true,
    result: {
      distanceM: body.distanceM, durationS: body.durationS,
      geometry: { type: 'LineString', coordinates: geometry.coordinates as Array<[number, number]> },
    },
  };
}

/** Nearest address / place name for one point via the server reverse proxy. */
export async function reverseGeocode(lat: number, lon: number, opts: NavigationClientOpts = {}): Promise<ReverseOutcome> {
  let res: Response;
  try {
    res = await clientFetch(opts)(`${clientBase(opts)}/navigation/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`);
  } catch {
    return { ok: false, error: 'unreachable' };
  }
  if (res.status === 404) return { ok: false, error: 'place_not_found', status: 404 };
  if (!res.ok) return { ok: false, error: 'server_error', status: res.status };
  const body = await readJson(res);
  if (typeof body.displayName !== 'string' || !body.displayName.trim()) return { ok: false, error: 'server_error', status: res.status };
  return { ok: true, displayName: body.displayName };
}

/* ------------------------------------------------------------------ */
/* Dynamic ETA                                                         */
/* ------------------------------------------------------------------ */

export interface EtaEstimate {
  /** Epoch ms of the estimated arrival, or null when it cannot be estimated. */
  etaAtMs: number | null;
  /** Seconds until arrival, or null. */
  etaSeconds: number | null;
  basis: 'measured-speed' | 'route-estimate' | 'unavailable';
  reason: string | null;
}

/**
 * ETA from remaining ROAD distance + the route estimate + measured
 * speed — never from a single unstable GPS speed reading:
 * - Moving with a reliable measured speed (≥5 km/h, status ok):
 *   ETA = remaining / measured speed. A sanity guard keeps it within
 *   3× of the routing-service duration; outside that band the route
 *   estimate wins (a noisy speed must not invent an arrival time).
 * - Stationary, inaccurate, or too little speed history: the
 *   routing-service duration (traffic-free).
 * - Neither: unavailable, said plainly.
 */
export function estimateEta(
  remainingM: number,
  routeDurationS: number | null,
  speed: SpeedReport,
  nowMs: number,
): EtaEstimate {
  if (!Number.isFinite(remainingM) || remainingM < 0) {
    return { etaAtMs: null, etaSeconds: null, basis: 'unavailable', reason: 'Remaining distance is not known.' };
  }
  if (remainingM === 0) {
    return { etaAtMs: nowMs, etaSeconds: 0, basis: 'route-estimate', reason: null };
  }
  const measuredKmh = speed.status === 'ok' ? speed.currentKmh : null;
  if (measuredKmh !== null && measuredKmh >= 5) {
    const measuredSeconds = remainingM / (measuredKmh / 3.6);
    if (routeDurationS === null || (measuredSeconds <= routeDurationS * 3 && measuredSeconds >= routeDurationS / 3)) {
      const etaSeconds = Math.round(measuredSeconds);
      return { etaAtMs: nowMs + etaSeconds * 1000, etaSeconds, basis: 'measured-speed', reason: null };
    }
    // Measured speed disagrees wildly with the route — trust the route.
  }
  if (routeDurationS !== null && Number.isFinite(routeDurationS) && routeDurationS >= 0) {
    const etaSeconds = Math.round(routeDurationS);
    return {
      etaAtMs: nowMs + etaSeconds * 1000, etaSeconds, basis: 'route-estimate',
      reason: speed.status === 'ok'
        ? 'Using the routing-service estimate (measured speed is too low or unsteady to improve it).'
        : 'Using the routing-service estimate (no reliable measured speed right now).',
    };
  }
  return { etaAtMs: null, etaSeconds: null, basis: 'unavailable', reason: 'ETA is unavailable — no route estimate and no reliable measured speed.' };
}

/** "6:42 PM" for an epoch-ms arrival (device locale). Null-safe. */
export function formatArrivalTime(etaAtMs: number | null): string {
  if (etaAtMs === null) return '—';
  try {
    return new Date(etaAtMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '—';
  }
}

/* ------------------------------------------------------------------ */
/* Shared navigation state (voice actions ↔ NavigationPanel).          */
/* In-memory only, this page load only — never persisted, never sent  */
/* to the server. The panel subscribes; voice actions write.          */
/* ------------------------------------------------------------------ */

let navState: NavigationState = { destination: null, route: null, consentToStoreSession: false };
const navListeners = new Set<() => void>();

export function getNavigationState(): NavigationState {
  return { ...navState, destination: navState.destination ? { ...navState.destination } : null };
}

export function setNavigationDestination(destination: NavigationDestination | null): void {
  navState = { ...navState, destination, route: destination ? navState.route : null };
  for (const l of navListeners) { try { l(); } catch { /* a listener must never break the store */ } }
}

export function setNavigationRoute(route: RouteResult | null): void {
  navState = { ...navState, route };
  for (const l of navListeners) { try { l(); } catch { /* ignore */ } }
}

export function setNavigationConsent(consent: boolean): void {
  navState = { ...navState, consentToStoreSession: consent };
  for (const l of navListeners) { try { l(); } catch { /* ignore */ } }
}

export function clearNavigation(): void {
  navState = { destination: null, route: null, consentToStoreSession: navState.consentToStoreSession };
  for (const l of navListeners) { try { l(); } catch { /* ignore */ } }
}

export function subscribeNavigation(listener: () => void): () => void {
  navListeners.add(listener);
  return () => { navListeners.delete(listener); };
}

/**
 * Notify all navigation listeners without changing stored state.
 * FIXUP D1 (26 Nov 2026): voice track start/stop change SERVICE state
 * (toolsS2 GPS session) but write nothing to the store, so the panel
 * would never re-sync. The track actions call this so the panel's
 * subscription re-reads tracking state from the service.
 */
export function notifyNavigation(): void {
  for (const l of navListeners) { try { l(); } catch { /* ignore */ } }
}

/* ------------------------------------------------------------------ */
/* Voice actions (async — run via executeCommandAsync).                */
/* ------------------------------------------------------------------ */

function done(message: string): ActionOutcome {
  return { status: 'done_locally', message };
}

function unavailable(message: string): ActionOutcome {
  return { status: 'unavailable', message };
}

function invalid(message: string): ActionOutcome {
  return { status: 'invalid', message };
}

function slots(cmd: ParsedCommand): Record<string, unknown> {
  return cmd as unknown as Record<string, unknown>;
}

function navFetch(ctx: ActionContext): typeof fetch {
  return ctx.infoFetch ?? fetch;
}

function navBase(ctx: ActionContext): string {
  return ctx.infoBaseUrl ?? getApiBaseUrl();
}

function fixLabel(fix: GpsFix): string {
  return `${fix.latitude.toFixed(5)}, ${fix.longitude.toFixed(5)}`;
}

function speedLine(speed: SpeedReport): string {
  if (speed.status === 'unavailable') return 'Speed is unavailable right now — no GPS speed reading yet.';
  if (speed.status === 'unreliable') return `Speed is unreliable right now (${speed.reason ?? 'poor GPS accuracy'}).`;
  if (speed.currentKmh === null) return 'Speed is unavailable right now — no GPS speed reading yet.';
  return `Your current GPS-estimated speed is ${speed.currentKmh} kilometres per hour`
    + (speed.averageKmh !== null ? ` (average ${speed.averageKmh} km/h` : '')
    + (speed.maxKmh !== null ? `${speed.averageKmh !== null ? ', ' : ' ('}maximum ${speed.maxKmh} km/h` : '')
    + (speed.averageKmh !== null || speed.maxKmh !== null ? ')' : '')
    + ` — GPS accuracy ±${speed.accuracyM ?? '?'} m.`;
}

function speedLineUr(speed: SpeedReport): string {
  if (speed.status === 'unavailable') return 'Speed abhi available nahi hai — GPS speed reading nahi mili.';
  if (speed.status === 'unreliable') return `Speed abhi unreliable hai (${speed.reason ?? 'GPS accuracy kharab hai'}).`;
  if (speed.currentKmh === null) return 'Speed abhi available nahi hai — GPS speed reading nahi mili.';
  return `Aap ki maujooda GPS speed ${speed.currentKmh} km/h hai`
    + (speed.averageKmh !== null ? ` (average ${speed.averageKmh} km/h` : '')
    + (speed.maxKmh !== null ? `${speed.averageKmh !== null ? ', ' : ' ('}maximum ${speed.maxKmh} km/h` : '')
    + (speed.averageKmh !== null || speed.maxKmh !== null ? ')' : '')
    + ` — GPS accuracy ±${speed.accuracyM ?? '?'} m.`;
}

async function resolveDestination(
  cmd: ParsedCommand,
  ctx: ActionContext,
): Promise<{ destination: NavigationDestination; error: ActionOutcome | null }> {
  const spoken = typeof slots(cmd).destination === 'string' ? (slots(cmd).destination as string).trim() : '';
  const stored = getNavigationState().destination;
  if (spoken) {
    const geocoded = await geocodePlace(spoken, { fetchFn: navFetch(ctx), baseUrl: navBase(ctx) });
    if (!geocoded.ok) {
      if (geocoded.error === 'place_not_found') {
        return { destination: { query: spoken, lat: 0, lon: 0, displayName: '' }, error: unavailable(`I could not find a place called "${spoken}" — please say or type the full place name or city. I never guess coordinates.`) };
      }
      return { destination: { query: spoken, lat: 0, lon: 0, displayName: '' }, error: unavailable('The place lookup is unavailable right now (server unreachable). Please try again.') };
    }
    const dest: NavigationDestination = { query: spoken, lat: geocoded.result.lat, lon: geocoded.result.lon, displayName: geocoded.result.displayName };
    setNavigationDestination(dest);
    return { destination: dest, error: null };
  }
  if (stored) return { destination: stored, error: null };
  return {
    destination: { query: '', lat: 0, lon: 0, displayName: '' },
    error: invalid('No destination is set yet — say "my destination is Lahore" or "take me to Lahore" first.'),
  };
}

async function routeFromCurrentFix(
  destination: NavigationDestination,
  ctx: ActionContext,
): Promise<{ fix: GpsFix; route: RouteResult } | { fix: null; route: null; error: ActionOutcome }> {
  const { fix, error } = await toolsS2().getCurrentFix();
  if (!fix) return { fix: null, route: null, error: unavailable(error ?? 'GPS fix nahi mila — location permission allow karain.') };
  const routed = await fetchRoute({ lat: fix.latitude, lon: fix.longitude }, { lat: destination.lat, lon: destination.lon }, { fetchFn: navFetch(ctx), baseUrl: navBase(ctx) });
  if (!routed.ok) return { fix: null, route: null, error: unavailable('The route lookup is unavailable right now (server unreachable). Please try again.') };
  setNavigationRoute(routed.result);
  return { fix, route: routed.result };
}

export const navWhereAmIAction: ActionDefinition = {
  name: 'navigation_where_am_i',
  intents: ['nav_where_am_i' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    void cmd;
    const { fix, error } = await toolsS2().getCurrentFix();
    if (!fix) return unavailable(error ?? 'GPS fix nahi mila.');
    const accuracy = `GPS accuracy ±${fix.accuracyM ?? '?'} m`;
    const reversed = await reverseGeocode(fix.latitude, fix.longitude, { fetchFn: navFetch(ctx), baseUrl: navBase(ctx) });
    if (ctx.language === 'ur') {
      return reversed.ok
        ? done(`Aap is waqt ${reversed.displayName} ke qareeb hain (${accuracy}).`)
        : done(`Aap ki live location ${fixLabel(fix)} hai (${accuracy}). Qareebi jagah ka naam abhi nahi mil saka.`);
    }
    return reversed.ok
      ? done(`You are currently near ${reversed.displayName} (${accuracy}).`)
      : done(`Your live location is ${fixLabel(fix)} (${accuracy}). I could not get a nearby place name right now.`);
  },
};

export const navTrackStartAction: ActionDefinition = {
  name: 'navigation_track_start',
  intents: ['nav_track_start' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (): ActionOutcome => {
    const svc = toolsS2();
    if (svc.gpsState.active) {
      notifyNavigation();
      return done('Location tracking is already running — your live position is being followed on the map.');
    }
    if (!svc.startTrack()) return unavailable(svc.gpsState.error ?? 'Geolocation is not available on this device/browser.');
    // FIXUP D1: the panel subscribes to the store — tell it the
    // service is now tracking so it shows live state + Stop.
    notifyNavigation();
    return done('Location tracking started — I am following your live GPS position. Say "stop tracking my location" or tap Stop Tracking to stop. Tracking only runs while this page is open and you allow location.');
  },
};

export const navTrackStopAction: ActionDefinition = {
  name: 'navigation_track_stop',
  intents: ['nav_track_stop' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (): ActionOutcome => {
    const svc = toolsS2();
    const session = svc.stopTrack();
    // FIXUP D1: tell the panel the service stopped, so its live
    // display + Stop button clear even for a voice-started session.
    notifyNavigation();
    const mins = session.startedAt === null ? 0 : (Date.now() - session.startedAt) / 60000;
    return done(`Location tracking stopped — ${formatDistance(session.distanceM)} tracked in ${mins.toFixed(1)} minutes. Your position is no longer being followed.`);
  },
};

export const navSetDestinationAction: ActionDefinition = {
  name: 'navigation_set_destination',
  intents: ['nav_set_destination' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    const { destination, error } = await resolveDestination(cmd, ctx);
    if (error) return error;
    const routed = await routeFromCurrentFix(destination, ctx);
    if ('error' in routed && routed.error) {
      // Destination is set even when the route cannot be built yet
      // (e.g. no GPS fix) — the panel picks the route up once a fix exists.
      return ctx.language === 'ur'
        ? done(`Manzil set ho gayi: ${destination.displayName}. Rasta abhi nahi ban saka — ${routed.error.message}`)
        : done(`Destination set: ${destination.displayName}. The route could not be built yet — ${routed.error.message}`);
    }
    const route = (routed as { route: RouteResult }).route;
    const eta = estimateEta(route.distanceM, route.durationS, toolsS2().getSpeedReport(), Date.now());
    const arrival = eta.etaAtMs !== null ? `, estimated arrival ${formatArrivalTime(eta.etaAtMs)}` : '';
    return ctx.language === 'ur'
      ? done(`Manzil set ho gayi: ${destination.displayName}. Sarak ka fasla ${formatDistance(route.distanceM)} hai${arrival} (traffic-free estimate).`)
      : done(`Destination set: ${destination.displayName}. The remaining road distance is ${formatDistance(route.distanceM)}${arrival} (traffic-free estimate).`);
  },
};

export const navHowFarAction: ActionDefinition = {
  name: 'navigation_how_far',
  intents: ['nav_how_far' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    const { destination, error } = await resolveDestination(cmd, ctx);
    if (error) return error;
    const routed = await routeFromCurrentFix(destination, ctx);
    if ('error' in routed && routed.error) return routed.error;
    const route = (routed as { route: RouteResult }).route;
    return ctx.language === 'ur'
      ? done(`Aap ki manzil (${destination.displayName}) ka baaqi sarak ka fasla ${formatDistance(route.distanceM)} hai.`)
      : done(`The remaining road distance to ${destination.displayName} is ${formatDistance(route.distanceM)}.`);
  },
};

export const navEtaAction: ActionDefinition = {
  name: 'navigation_eta',
  intents: ['nav_eta' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    const { destination, error } = await resolveDestination(cmd, ctx);
    if (error) return error;
    const routed = await routeFromCurrentFix(destination, ctx);
    if ('error' in routed && routed.error) return routed.error;
    const route = (routed as { route: RouteResult }).route;
    const eta = estimateEta(route.distanceM, route.durationS, toolsS2().getSpeedReport(), Date.now());
    if (eta.etaAtMs === null) return unavailable(eta.reason ?? 'ETA is unavailable right now.');
    const arrival = formatArrivalTime(eta.etaAtMs);
    return ctx.language === 'ur'
      ? done(`Aap ki manzil (${destination.displayName}) ka baaqi sarak ka fasla ${formatDistance(route.distanceM)} hai, aur aap ki estimated arrival ${arrival} hai (traffic-free estimate).`)
      : done(`The remaining road distance is ${formatDistance(route.distanceM)}, and your estimated arrival time is ${arrival} (traffic-free estimate).`);
  },
};

export const navSpeedAction: ActionDefinition = {
  name: 'navigation_speed',
  intents: ['nav_speed' as ParsedCommand['kind']],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (_cmd, ctx): ActionOutcome => {
    const speed = toolsS2().getSpeedReport();
    if (speed.status === 'unavailable') return unavailable(speed.reason ?? 'Speed is unavailable right now.');
    return done(ctx.language === 'ur' ? speedLineUr(speed) : speedLine(speed));
  },
};

export const NAVIGATION_ACTIONS: ActionDefinition[] = [
  navWhereAmIAction,
  navTrackStartAction,
  navTrackStopAction,
  navSetDestinationAction,
  navHowFarAction,
  navEtaAction,
  navSpeedAction,
];
