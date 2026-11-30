// @ts-nocheck
/**
 * Tools §AG Stream 2 — time & clock actions (#1–8).
 *
 * ALREADY EXISTED (kept, not rebuilt): get_time / get_date
 * (src/modules/actions/get-time.ts, get-date.ts — real device clock).
 *
 * NEW here: stopwatch, countdown, world clock, date calculator, age
 * calculator, timezone converter, local focus timer. The alarm
 * (#4) lives in the REPLACED src/modules/actions/set-alarm.ts
 * (real ringing alarm now); local focus (#5) is ALSO the fallback
 * inside src/modules/actions/start-focus.ts when TXS is not connected.
 *
 * PARSER NOTE (shared-file contract): the new ParsedCommand kinds
 * ('tool_stopwatch_start', …) do not exist in parser.ts yet — the
 * coordinator adds them + the intent patterns from
 * tools-s2-intents.ts. Until then the kinds are cast at registration
 * so this file typechecks standalone; `run()` reads its slots
 * defensively (missing slot → `invalid` with guidance, never a guess).
 *
 * FREE GATE: every action reserves one local use via
 * reserveToolUseClient (10/day/feature, Free plan only — see tools-s2-gate.ts).
 * A refused use returns `unavailable` with the limit message and
 * performs nothing.
 */
import type { ParsedCommand } from '../command-engine/parser';
import type { ActionDefinition, ActionOutcome } from './types';
import {
  calculateAge, convertTimeZone, daysBetween, formatDuration, formatInTimeZone,
  isKnownTimeZone, parseDurationText, WORLD_CITIES,
} from './tools-s2-core';
import { reserveToolUseClient } from './tools-s2-gate';
import { toolsS2 } from './tools-s2-service';
import type { ToolS2GateKey } from './tools-s2-core';

/** Cast helper: new kinds the coordinator adds to ParsedCommand. */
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

/** Gate first; on refusal return `unavailable` and do nothing. */
function gate(feature: ToolS2GateKey): ActionOutcome | null {
  const check = reserveToolUseClient(feature);
  if (!check.allowed) return { status: 'unavailable', message: check.reason ?? 'Free plan daily limit reached for this tool.' };
  return null;
}

function invalid(message: string): ActionOutcome {
  return { status: 'invalid', message };
}

function done(message: string): ActionOutcome {
  return { status: 'done_locally', message };
}

/* ---------------- #1 Stopwatch ---------------- */

export const toolStopwatchAction: ActionDefinition = {
  name: 'tool_stopwatch',
  intents: [kind('tool_stopwatch_start'), kind('tool_stopwatch_stop'), kind('tool_stopwatch_lap'), kind('tool_stopwatch_reset')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_stopwatch');
    if (refused) return refused;
    const svc = toolsS2();
    switch (cmd.kind) {
      case 'tool_stopwatch_start': {
        const s = svc.startStopwatch();
        return done(`Stopwatch started — ${formatDuration(s.elapsedMs)} elapsed.`);
      }
      case 'tool_stopwatch_stop': {
        const s = svc.stopStopwatch();
        return done(`Stopwatch stopped at ${formatDuration(s.elapsedMs)}.${s.laps.length ? ` ${s.laps.length} lap(s) recorded.` : ''}`);
      }
      case 'tool_stopwatch_lap': {
        const s = svc.lapStopwatch();
        const lap = s.laps[s.laps.length - 1] ?? 0;
        return done(`Lap ${s.laps.length} — ${formatDuration(lap)}. Total ${formatDuration(s.elapsedMs)}.`);
      }
      case 'tool_stopwatch_reset': {
        svc.resetStopwatch();
        return done('Stopwatch reset to 0:00.');
      }
      default:
        return invalid('Not a stopwatch command.');
    }
  },
};

/* ---------------- #2 Countdown timer ---------------- */

export const toolCountdownAction: ActionDefinition = {
  name: 'tool_countdown',
  intents: [kind('tool_countdown_start'), kind('tool_countdown_cancel')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_countdown');
    if (refused) return refused;
    if (cmd.kind === 'tool_countdown_cancel') {
      toolsS2().cancelCountdown();
      return done('Countdown cancelled.');
    }
    const durationText = str(cmd, 'durationText') ?? str(cmd, 'text');
    if (!durationText) return invalid('Timer kitni dair ka ho? For example: "timer 5 minutes".');
    const parsed = parseDurationText(durationText, true);
    if (!parsed) return invalid(`"${durationText}" samajh nahi aaya — duration batayen, jaise "5 minutes" ya "1 hour 30 minutes".`);
    if (parsed.ms > 24 * 3_600_000) return invalid('Countdown zyada se zyada 24 ghante ka ho sakta hai.');
    toolsS2().startCountdown(parsed.ms, `Countdown ${parsed.label}`);
    return done(`Countdown started — ${parsed.label}. Tab khula rakhen: web par alarm sirf tab khula ho to bajta hai; APK mein background mein bhi bajta hai.`);
  },
};

/* ---------------- #3 World clock ---------------- */

export const toolWorldClockAction: ActionDefinition = {
  name: 'tool_world_clock',
  intents: [kind('tool_world_clock')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    const refused = gate('tool_world_clock');
    if (refused) return refused;
    const now = ctx?.now ?? new Date();
    const city = str(cmd, 'city');
    if (city) {
      const match = WORLD_CITIES.find((c) => c.label.toLowerCase() === city.toLowerCase())
        ?? WORLD_CITIES.find((c) => c.label.toLowerCase().includes(city.toLowerCase()));
      if (!match) {
        return invalid(`"${city}" world clock list mein nahi hai. Try: Karachi, Dubai, London, New York, Tokyo.`);
      }
      return done(`${match.label} mein abhi ${formatInTimeZone(now, match.timeZone)} hai.`);
    }
    const lines = WORLD_CITIES.filter((c) => ['Karachi', 'Dubai', 'London', 'New York', 'Tokyo', 'Sydney'].includes(c.label))
      .map((c) => `${c.label}: ${formatInTimeZone(now, c.timeZone)}`).join('; ');
    return done(`World clock — ${lines}.`);
  },
};

/* ---------------- #5 Local focus / Pomodoro ---------------- */

export const toolFocusAction: ActionDefinition = {
  name: 'tool_focus_local',
  intents: [kind('tool_focus_start'), kind('tool_focus_stop')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_focus');
    if (refused) return refused;
    if (cmd.kind === 'tool_focus_stop') {
      toolsS2().stopFocus();
      return done('Local focus timer stopped.');
    }
    const minutes = num(cmd, 'minutes') ?? 25;
    if (minutes < 1 || minutes > 180) return invalid('Focus session 1 se 180 minutes ke darmiyan hona chahiye.');
    const breakMinutes = num(cmd, 'breakMinutes') ?? 5;
    toolsS2().startFocus(minutes, breakMinutes);
    return done(`Local focus timer shuru — ${minutes} minutes focus, phir ${breakMinutes} minute break. Yeh device par chalta hai, TXS connection ki zaroorat nahi. Tab khula rakhen taake khatam hone par alarm baje.`);
  },
};

/* ---------------- #6 Date calculator ---------------- */

export const toolDateCalculatorAction: ActionDefinition = {
  name: 'tool_date_calculator',
  intents: [kind('tool_date_diff')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_date_calculator');
    if (refused) return refused;
    const from = str(cmd, 'fromDate');
    const to = str(cmd, 'toDate');
    if (!from || !to) return invalid('Do tareekhen chahiye (YYYY-MM-DD), jaise: "days between 2026-01-01 and 2026-11-20".');
    const days = daysBetween(from, to);
    if (days === null) return invalid('Tareekh ka format ghalat hai — YYYY-MM-DD use karain, jaise 2026-11-20.');
    const abs = Math.abs(days);
    return done(`${from} se ${to} tak ${abs} din hain${days < 0 ? ' (pehli tareekh doosri se baad ki hai)' : ''}.`);
  },
};

/* ---------------- #7 Age calculator ---------------- */

export const toolAgeCalculatorAction: ActionDefinition = {
  name: 'tool_age_calculator',
  intents: [kind('tool_age_calc')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_age_calculator');
    if (refused) return refused;
    const birth = str(cmd, 'birthDate');
    if (!birth) return invalid('Date of birth chahiye (YYYY-MM-DD), jaise: "my age, born 1990-05-14".');
    const asOf = str(cmd, 'asOfDate') ?? new Date().toISOString().slice(0, 10);
    const age = calculateAge(birth, asOf);
    if (!age) return invalid('Date of birth ghalat hai ya aaj se baad ki hai — YYYY-MM-DD use karain.');
    return done(`Age: ${age.years} saal, ${age.months} mahine, ${age.days} din (kul ${age.totalDays} din).`);
  },
};

/* ---------------- #8 Time zone converter ---------------- */

export const toolTimezoneConverterAction: ActionDefinition = {
  name: 'tool_timezone_converter',
  intents: [kind('tool_tz_convert')],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd): ActionOutcome => {
    const refused = gate('tool_timezone_converter');
    if (refused) return refused;
    const timeText = str(cmd, 'timeText');
    const fromZone = str(cmd, 'fromZone');
    const toZone = str(cmd, 'toZone');
    if (!timeText || !fromZone || !toZone) {
      return invalid('Time zone convert ke liye waqt aur dono zones chahiye, jaise: "2:30 PM Karachi to London".');
    }
    if (!isKnownTimeZone(fromZone)) return invalid(`Time zone "${fromZone}" nahi pehchana gaya.`);
    if (!isKnownTimeZone(toZone)) return invalid(`Time zone "${toZone}" nahi pehchana gaya.`);
    const dateIso = str(cmd, 'date') ?? new Date().toISOString().slice(0, 10);
    const converted = convertTimeZone(dateIso, timeText, fromZone, toZone);
    if (converted === null) return invalid(`"${timeText}" convert nahi ho saka — waqt "2:30 PM" jaisa likhain.`);
    return done(`${timeText} (${fromZone}) = ${converted} (${toZone}) on ${dateIso}.`);
  },
};

export const TOOLS_S2_TIME_ACTIONS: ActionDefinition[] = [
  toolStopwatchAction,
  toolCountdownAction,
  toolWorldClockAction,
  toolFocusAction,
  toolDateCalculatorAction,
  toolAgeCalculatorAction,
  toolTimezoneConverterAction,
];
