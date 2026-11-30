// @ts-nocheck
/**
 * Tools §AG Stream 2 — GPS, speed & travel actions (#9–18).
 *
 * REAL-ONLY (binding): speed, altitude, coordinates, distance and
 * routes come ONLY from a live GPS fix (navigator.geolocation with
 * permission, or the APK FusedLocationProvider via JssLocationPlugin).
 * No fix / no permission → `unavailable` + reason, never a guessed
 * number. Steps need the APK sensor; the web has no step API.
 *
 * Async — run via `executeCommandAsync` / `processTurn` (same as
 * get_weather). The sync registry path reports async actions honestly.
 *
 * PARSER NOTE: new kinds are cast (see tools-s2-time.ts header) —
 * the coordinator adds them to parser.ts + tools-s2-intents.ts.
 *
 * FREE GATE: one local use per voice call (10/day per feature, Free only).
 * Server-backed persistence (save route / trip) ALSO reserves the
 * server gate in tools-s2-routes.js when the panel calls it.
 */
import type { ParsedCommand } from '../command-engine/parser';
import type { ActionDefinition, ActionOutcome } from './types';
import {
  bearingToCompass, formatDistance, fuelEfficiencyKmPerLitre,
  fuelEfficiencyLPer100km, parseLatLon, speedToKmh, speedToMph, trackDistanceMeters,
} from './tools-s2-core';
import type { ToolS2GateKey } from './tools-s2-core';
import { reserveToolUseClient } from './tools-s2-gate';
import { toolsS2 } from './tools-s2-service';

const kind = (k: string) => k as ParsedCommand['kind'];

function slots(cmd: ParsedCommand): Record<string, unknown> {
  return cmd as unknown as Record<string, unknown>;
}

function str(cmd: ParsedCommand, key: string): string | null {
  const v = slots(cmd)[key];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function num(cmd: ParsedCommand, key: string): number | null {
  const v = slots(cmd)[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function gate(feature: ToolS2GateKey): ActionOutcome | null {
  const check = reserveToolUseClient(feature);
  if (!check.allowed) return { status: 'unavailable', message: check.reason ?? 'Free plan daily limit reached for this tool.' };
  return null;
}

function done(message: string): ActionOutcome {
  return { status: 'done_locally', message };
}

function unavailable(message: string): ActionOutcome {
  return { status: 'unavailable', message };
}

function invalid(message: string): ActionOutcome {
  return { status: 'invalid', message };
}

/* ---------------- #9 GPS speedometer ---------------- */

export const toolSpeedometerAction: ActionDefinition = {
  name: 'tool_speedometer',
  intents: [kind('tool_speed')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (cmd): Promise<ActionOutcome> => {
    const refused = gate('tool_speedometer');
    if (refused) return refused;
    void cmd;
    const { fix, error } = await toolsS2().getCurrentFix();
    if (!fix) return unavailable(error ?? 'GPS fix nahi mila.');
    const kmh = speedToKmh(fix.speedMps);
    if (kmh === null) {
      return done('Speedometer: GPS fix mil gaya, lekin device ne speed report nahi ki (aksar stationary hone par speed null hoti hai — chalte waqt dobara poochain).');
    }
    return done(`Aap ki speed ${kmh} km/h hai (${speedToMph(fix.speedMps)} mph). GPS accuracy ±${fix.accuracyM ?? '?'} m.`);
  },
};

/* ---------------- #10 Running speed tracker ---------------- */

export const toolRunningTrackerAction: ActionDefinition = {
  name: 'tool_running_tracker',
  intents: [kind('tool_running_start'), kind('tool_running_stop')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_running_tracker');
    if (refused) return refused;
    const svc = toolsS2();
    if (cmd.kind === 'tool_running_stop') {
      const session = svc.stopTrack();
      const minutes = session.startedAt === null ? 0 : (Date.now() - session.startedAt) / 60000;
      const pace = session.distanceM > 0 && minutes > 0 ? (minutes / (session.distanceM / 1000)).toFixed(1) : null;
      return done(`Running khatam — fasla ${formatDistance(session.distanceM)}, waqt ${minutes.toFixed(1)} minute${pace ? `, pace ${pace} min/km` : ''}.`);
    }
    if (!svc.startTrack()) {
      return unavailable(svc.gpsState.error ?? 'Geolocation is not available on this device/browser.');
    }
    return done('Running tracker shuru — GPS track ho raha hai. Location permission allow karain; "stop running" keh kar khatam karain.');
  },
};

/* ---------------- #11 Distance tracker ---------------- */

export const toolDistanceTrackerAction: ActionDefinition = {
  name: 'tool_distance_tracker',
  intents: [kind('tool_distance')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (): ActionOutcome => {
    const refused = gate('tool_distance_tracker');
    if (refused) return refused;
    const s = toolsS2().gpsState;
    if (!s.active && s.fixes.length === 0) {
      return done('Distance tracker abhi chal nahi raha. Panel se "Start tracking" dabayen ya "start running" kahain — fasla GPS track se count hota hai, andaza nahi lagaya jata.');
    }
    return done(`Distance tracker: ${formatDistance(s.distanceM)} covered, ${s.fixes.length} GPS points${s.active ? ' (tracking chal raha hai)' : ' (tracking ruka hua hai)'}.`);
  },
};

/* ---------------- #12 Digital compass ---------------- */

export const toolCompassAction: ActionDefinition = {
  name: 'tool_compass',
  intents: [kind('tool_compass')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (): Promise<ActionOutcome> => {
    const refused = gate('tool_compass');
    if (refused) return refused;
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      return unavailable('Compass is device par available nahi hai — is browser mein orientation sensor nahi milta. APK mein compass sensor se heading milti hai.');
    }
    const heading = await new Promise<number | null>((resolve) => {
      let settled = false;
      const done_ = (v: number | null) => { if (!settled) { settled = true; resolve(v); } };
      const handler = (e: DeviceOrientationEvent) => {
        const h = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
        if (typeof h === 'number') { window.removeEventListener('deviceorientation', handler); done_(h); }
        else if (e.alpha !== null) { window.removeEventListener('deviceorientation', handler); done_(e.alpha); }
      };
      window.addEventListener('deviceorientation', handler);
      setTimeout(() => { window.removeEventListener('deviceorientation', handler); done_(null); }, 3000);
    });
    if (heading === null) return unavailable('Compass heading nahi mili — sensor se data nahi aaya (device ko hilayen ya permission allow karain).');
    return done(`Compass: ${Math.round(heading)}° (${bearingToCompass(heading)}).`);
  },
};

/* ---------------- #13 Altimeter ---------------- */

export const toolAltimeterAction: ActionDefinition = {
  name: 'tool_altimeter',
  intents: [kind('tool_altimeter')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (): Promise<ActionOutcome> => {
    const refused = gate('tool_altimeter');
    if (refused) return refused;
    const svc = toolsS2();
    const { fix } = await svc.getCurrentFix();
    const baro = await svc.getPressureAltitude();
    const gpsPart = fix?.altitude !== null && fix?.altitude !== undefined
      ? `GPS altitude ${Math.round(fix.altitude)} m`
      : 'GPS altitude is fix mein nahi thi';
    if (baro.available && baro.altitudeM !== null) {
      return done(`Altimeter: barometric altitude ${Math.round(baro.altitudeM)} m (pressure ${baro.pressureHpa ?? '?'} hPa — mausam se thora farq aa sakta hai). ${gpsPart}.`);
    }
    if (fix?.altitude !== null && fix?.altitude !== undefined) {
      return done(`Altimeter: ${gpsPart}. Barometric altitude ke liye APK + pressure sensor chahiye (${baro.reason ?? 'sensor nahi mila'}).`);
    }
    return unavailable('Altitude nahi mili — GPS fix mein altitude nahi thi aur barometer available nahi hai. Khuli jagah par GPS on kar ke dobara koshish karain.');
  },
};

/* ---------------- #14 GPS coordinates ---------------- */

export const toolGpsCoordinatesAction: ActionDefinition = {
  name: 'tool_gps_coordinates',
  intents: [kind('tool_coordinates')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (): Promise<ActionOutcome> => {
    const refused = gate('tool_gps_coordinates');
    if (refused) return refused;
    const { fix, error } = await toolsS2().getCurrentFix();
    if (!fix) return unavailable(error ?? 'GPS fix nahi mila.');
    return done(`Aap ki location: ${fix.latitude.toFixed(6)}, ${fix.longitude.toFixed(6)} (accuracy ±${fix.accuracyM ?? '?'} m).`);
  },
};

/* ---------------- #15 Trip meter ---------------- */

export const toolTripMeterAction: ActionDefinition = {
  name: 'tool_trip_meter',
  intents: [kind('tool_trip_start'), kind('tool_trip_stop'), kind('tool_trip_status')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_trip_meter');
    if (refused) return refused;
    const svc = toolsS2();
    if (cmd.kind === 'tool_trip_start') {
      if (!svc.startTrack()) return unavailable(svc.gpsState.error ?? 'Geolocation is not available on this device/browser.');
      return done('Trip meter shuru — fasla aur waqt GPS se count ho raha hai.');
    }
    if (cmd.kind === 'tool_trip_stop') {
      const s = svc.stopTrack();
      const mins = s.startedAt === null ? 0 : (Date.now() - s.startedAt) / 60000;
      return done(`Trip khatam — fasla ${formatDistance(s.distanceM)}, waqt ${mins.toFixed(1)} minute.`);
    }
    const s = svc.gpsState;
    if (!s.active && s.fixes.length === 0) return done('Trip meter abhi chal nahi raha. "Start trip" kahain ya panel se shuru karain.');
    const mins = s.startedAt === null ? 0 : (Date.now() - s.startedAt) / 60000;
    return done(`Trip meter: ${formatDistance(s.distanceM)} in ${mins.toFixed(1)} minute${s.active ? ' (chal raha hai)' : ''}.`);
  },
};

/* ---------------- #16 Fuel efficiency calculator ---------------- */

export const toolFuelEfficiencyAction: ActionDefinition = {
  name: 'tool_fuel_efficiency',
  intents: [kind('tool_fuel_efficiency')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_fuel_efficiency');
    if (refused) return refused;
    const distanceKm = num(cmd, 'distanceKm');
    const fuelLitres = num(cmd, 'fuelLitres');
    if (distanceKm === null || fuelLitres === null) {
      return invalid('Fuel efficiency ke liye fasla (km) aur petrol (litres) chahiye, jaise: "fuel efficiency 400 km 25 litres".');
    }
    const kpl = fuelEfficiencyKmPerLitre(distanceKm, fuelLitres);
    const l100 = fuelEfficiencyLPer100km(distanceKm, fuelLitres);
    if (kpl === null || l100 === null) return invalid('Fasla aur petrol dono 0 se zyada hone chahiye.');
    return done(`Fuel efficiency: ${kpl} km/litre (${l100} L/100 km) — ${distanceKm} km par ${fuelLitres} litres.`);
  },
};

/* ---------------- #17 Walking step counter ---------------- */

export const toolStepCounterAction: ActionDefinition = {
  name: 'tool_step_counter',
  intents: [kind('tool_steps')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: async (): Promise<ActionOutcome> => {
    const refused = gate('tool_step_counter');
    if (refused) return refused;
    const r = await toolsS2().getStepCount();
    if (!r.available || r.steps === null) return unavailable(r.reason ?? 'Step counter available nahi hai.');
    return done(`Aaj ke steps: ${r.steps} (Android step sensor se, APK mein).`);
  },
};

/* ---------------- #18 Route tracker ---------------- */

export const toolRouteTrackerAction: ActionDefinition = {
  name: 'tool_route_tracker',
  intents: [kind('tool_route_start'), kind('tool_route_stop'), kind('tool_route_save'), kind('tool_route_distance')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_route_tracker');
    if (refused) return refused;
    const svc = toolsS2();
    if (cmd.kind === 'tool_route_start') {
      if (!svc.startTrack()) return unavailable(svc.gpsState.error ?? 'Geolocation is not available on this device/browser.');
      return done('Route tracking shuru — GPS route record ho raha hai.');
    }
    if (cmd.kind === 'tool_route_stop') {
      const s = svc.stopTrack();
      return done(`Route tracking ruka — ${s.fixes.length} points, ${formatDistance(s.distanceM)}. Save karne ke liye "save route" kahain.`);
    }
    if (cmd.kind === 'tool_route_save') {
      const label = str(cmd, 'label') ?? `Route ${new Date().toLocaleDateString('en-GB')}`;
      const saved = svc.saveRoute(label);
      if (!saved.saved) return unavailable(`Route save nahi ho saki — kam az kam 2 GPS points chahiye (mile: ${saved.points}). Pehle tracking shuru karain.`);
      return done(`Route save ho gaya — "${label}", ${saved.points} points. Server par save karne ke liye panel se sync karain (sign-in zaroori).`);
    }
    // tool_route_distance: distance between two lat/lon points from slots.
    const from = str(cmd, 'from');
    const to = str(cmd, 'to');
    if (from && to) {
      const a = parseLatLon(from);
      const b = parseLatLon(to);
      if (!a || !b) return invalid('Coordinates "lat, lon" format mein dein, jaise "24.8607, 67.0011".');
      const d = trackDistanceMeters([a, b]);
      return done(`Seedha fasla: ${formatDistance(d)}.`);
    }
    const s = svc.gpsState;
    return done(`Route tracker: ${formatDistance(s.distanceM)} tracked, ${s.fixes.length} points${s.active ? ' (recording)' : ''}.`);
  },
};

export const TOOLS_S2_TRAVEL_ACTIONS: ActionDefinition[] = [
  toolSpeedometerAction,
  toolRunningTrackerAction,
  toolDistanceTrackerAction,
  toolCompassAction,
  toolAltimeterAction,
  toolGpsCoordinatesAction,
  toolTripMeterAction,
  toolFuelEfficiencyAction,
  toolStepCounterAction,
  toolRouteTrackerAction,
];
