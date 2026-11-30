// @ts-nocheck
/**
 * Tools §AG Stream 2 — Time & Clock panel (#1–8).
 *
 * Sections: Stopwatch, Countdown, World Clock, Alarm Clock (REAL
 * ringing), Focus Timer (LOCAL Pomodoro), Date Calculator, Age
 * Calculator, Time Zone Converter. get_time / get_date already exist
 * as voice actions — this panel surfaces the NEW tools.
 *
 * HONEST LIMITS shown in the UI: web alarms/countdowns ring only
 * while the tab is open (APK AlarmManager rings in the background);
 * world clock / converters use Intl on-device, no API.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SectionProps } from '../_shared/SectionKit';
import { getApiBaseUrl } from '../../modules/config';
import {
  calculateAge, convertTimeZone, daysBetween, formatDuration, formatInTimeZone,
  isKnownTimeZone, parseDurationText, WORLD_CITIES,
} from '../../modules/actions/tools-s2-core';
import { toolsS2, type AlarmEntry } from '../../modules/actions/tools-s2-service';
import { reserveS2ToolUse } from '../../modules/tools-s2/gate-client';
import { FeatureDisabledNotice, useFeatureVisibilityMap } from './s3-shared';

// D2 (item 1): every tool in this panel consults GET
// /api/v1/features/visible before it can run. A hidden tool renders
// only its heading + the honest "disabled by admin" notice — no
// runnable controls — and reserve() refuses it as defence in depth.
const TIME_TOOL_KEYS = [
  'tool_stopwatch', 'tool_countdown', 'tool_world_clock', 'tool_alarm',
  'tool_focus', 'tool_date_calculator', 'tool_age_calculator', 'tool_timezone_converter',
] as const;

const TIME_TOOL_LABELS: Record<string, string> = {
  tool_stopwatch: 'Stopwatch',
  tool_countdown: 'Countdown Timer',
  tool_world_clock: 'World Clock',
  tool_alarm: 'Alarm Clock',
  tool_focus: 'Focus Timer',
  tool_date_calculator: 'Date Calculator',
  tool_age_calculator: 'Age Calculator',
  tool_timezone_converter: 'Time Zone Converter',
};

export function TimeToolsPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, userEmail, skipInitialLoad = false }: SectionProps) {
  // Stage C5: S2 tools finally pass through the Free-plan gate
  // (POST /api/v1/tools-s2/use, local fallback). Action tools reserve
  // before they run; live-computed display tools (#3/#6/#7/#8) reserve
  // ONE use the first time the user changes their inputs in a visit.
  const [gateMessage, setGateMessage] = useState<string | null>(null);
  const visibility = useFeatureVisibilityMap(TIME_TOOL_KEYS, TIME_TOOL_LABELS, { fetchFn, baseUrl, userEmail, skipInitialLoad });
  const countedRef = useRef<Record<string, boolean>>({});
  const reserve = useCallback(async (key: string): Promise<boolean> => {
    // Visibility blocks first: a hidden tool never runs, even if a
    // control is somehow reached before the section re-renders.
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
  const [now, setNow] = useState(() => Date.now());
  const [sw, setSw] = useState(() => toolsS2().stopwatchState());
  const [cd, setCd] = useState(() => toolsS2().countdownState());
  const [cdText, setCdText] = useState('5 minutes');
  const [focus, setFocus] = useState(() => toolsS2().focusState());
  const [focusMin, setFocusMin] = useState('25');
  const [alarms, setAlarms] = useState<AlarmEntry[]>(() => toolsS2().listAlarms());
  const [alarmText, setAlarmText] = useState('7:30 am');
  const [alarmNote, setAlarmNote] = useState<string | null>(null);
  const [worldCity, setWorldCity] = useState('London');
  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2026-11-20');
  const [birth, setBirth] = useState('1990-05-14');
  const [tzTime, setTzTime] = useState('2:30 PM');
  const [tzFrom, setTzFrom] = useState('Asia/Karachi');
  const [tzTo, setTzTo] = useState('Europe/London');
  const [ringMsg, setRingMsg] = useState<string | null>(null);

  useEffect(() => {
    if (skipInitialLoad) return;
    const t = setInterval(() => {
      setNow(Date.now());
      setSw(toolsS2().stopwatchState());
      setCd(toolsS2().countdownState());
      setFocus(toolsS2().focusState());
    }, 250);
    const off = toolsS2().onRing((e) => setRingMsg(`${e.label} — ${new Date(e.at).toLocaleTimeString()}`));
    return () => { clearInterval(t); off(); };
  }, [skipInitialLoad]);

  const refreshAlarms = useCallback(() => setAlarms(toolsS2().listAlarms()), []);

  // D2: if a running tool is hidden mid-session, stop it — a disabled
  // stopwatch / countdown / focus timer must not keep running.
  useEffect(() => {
    if (visibility['tool_stopwatch']?.blocked) setSw(toolsS2().stopStopwatch());
    if (visibility['tool_countdown']?.blocked) setCd(toolsS2().cancelCountdown());
    if (visibility['tool_focus']?.blocked) setFocus(toolsS2().stopFocus());
  }, [visibility]);

  const addAlarm = useCallback(async () => {
    if (!(await reserve('tool_alarm'))) return;
    const entry = await toolsS2().scheduleAlarm(alarmText, `Alarm ${alarmText}`);
    if (!entry) { setAlarmNote(`"${alarmText}" samajh nahi aaya — waqt "7:30 am" jaisa likhain.`); return; }
    setAlarmNote(`Alarm set — ${new Date(entry.nextFireAt).toLocaleString()}. ${entry.nativeScheduled ? 'APK alarm bhi schedule ho gaya (background mein bajega).' : 'Web par sirf tab khula ho to bajega.'}`);
    refreshAlarms();
  }, [alarmText, refreshAlarms, reserve]);

  const dateDiff = daysBetween(fromDate, toDate);
  const age = calculateAge(birth, new Date(now).toISOString().slice(0, 10));
  const tzConverted = isKnownTimeZone(tzFrom) && isKnownTimeZone(tzTo)
    ? convertTimeZone(new Date(now).toISOString().slice(0, 10), tzTime, tzFrom, tzTo)
    : null;
  const worldTime = (() => {
    try { return formatInTimeZone(new Date(now), WORLD_CITIES.find((c) => c.label === worldCity)?.timeZone ?? 'Europe/London'); }
    catch { return '—'; }
  })();

  return (
    <section className="panel tools-s2-time-panel" aria-label="Time and clock tools">
      <h2>Time &amp; Clock Tools</h2>
      <p className="hint-text">Stopwatch, timer, world clock, alarm, focus, date/age/time-zone calculators.</p>
      {gateMessage && <p role="alert">{gateMessage}</p>}
      {ringMsg && <p role="status">🔔 {ringMsg}</p>}

      <h3>Stopwatch</h3>
      {visibility['tool_stopwatch']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_stopwatch']!.message!} />
      ) : (
        <>
          <p aria-live="polite">{formatDuration(sw.elapsedMs)}</p>
          <div className="row">
            <button type="button" onClick={() => void reserve('tool_stopwatch').then((ok) => { if (ok) setSw(toolsS2().startStopwatch()); })}>Start</button>
            <button type="button" onClick={() => setSw(toolsS2().stopStopwatch())}>Stop</button>
            <button type="button" onClick={() => setSw(toolsS2().lapStopwatch())}>Lap</button>
            <button type="button" onClick={() => setSw(toolsS2().resetStopwatch())}>Reset</button>
          </div>
          {sw.laps.length > 0 && <ol>{sw.laps.map((lap, i) => <li key={i}>Lap {i + 1} — {formatDuration(lap)}</li>)}</ol>}
        </>
      )}

      <h3>Countdown Timer</h3>
      {visibility['tool_countdown']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_countdown']!.message!} />
      ) : (
        <>
          <p aria-live="polite">{cd.running ? `Remaining: ${formatDuration(cd.remainingMs)}` : 'No countdown running.'}</p>
          <div className="row">
            <input aria-label="Countdown duration" value={cdText} onChange={(e) => setCdText(e.target.value)} />
            <button type="button" onClick={() => {
              const parsed = parseDurationText(cdText, true);
              if (!parsed) { setAlarmNote('Duration samajh nahi aayi — jaise "5 minutes".'); return; }
              void reserve('tool_countdown').then((ok) => { if (ok) setCd(toolsS2().startCountdown(parsed.ms, `Countdown ${parsed.label}`)); });
            }}>Start</button>
            <button type="button" onClick={() => setCd(toolsS2().cancelCountdown())}>Cancel</button>
          </div>
        </>
      )}

      <h3>World Clock</h3>
      {visibility['tool_world_clock']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_world_clock']!.message!} />
      ) : (
        <div className="row">
          <select aria-label="World city" value={worldCity} onChange={(e) => { reserveOnce('tool_world_clock'); setWorldCity(e.target.value); }}>
            {WORLD_CITIES.map((c) => <option key={c.label} value={c.label}>{c.label}</option>)}
          </select>
          <span>{worldTime}</span>
        </div>
      )}

      <h3>Alarm Clock (rings for real)</h3>
      <p className="hint-text">Web par alarm sirf tab khula ho to bajta hai. APK mein AlarmManager se background / lock screen par bhi bajta hai.</p>
      {visibility['tool_alarm']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_alarm']!.message!} />
      ) : (
        <>
          <div className="row">
            <input aria-label="Alarm time" value={alarmText} onChange={(e) => setAlarmText(e.target.value)} placeholder="7:30 am" />
            <button type="button" onClick={() => void addAlarm()}>Set alarm</button>
          </div>
          {alarmNote && <p role="status">{alarmNote}</p>}
          {alarms.length === 0 ? <p>No alarms set.</p> : (
            <ul>{alarms.map((a) => (
              <li key={a.id}>{a.label} — {new Date(a.nextFireAt).toLocaleString()}{a.repeatDaily ? ' (daily)' : ''}{' '}
                <button type="button" onClick={() => { toolsS2().cancelAlarm(a.id); refreshAlarms(); }}>Cancel</button>
              </li>
            ))}</ul>
          )}
        </>
      )}

      <h3>Focus Timer (local Pomodoro)</h3>
      {visibility['tool_focus']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_focus']!.message!} />
      ) : (
        <>
          <p aria-live="polite">{focus.running ? `${focus.phase === 'focus' ? 'Focus' : 'Break'} — ${formatDuration(focus.elapsedMs)} elapsed (${focus.focusMinutes} min focus)` : 'No focus session running. Local timer — TXS ki zaroorat nahi.'}</p>
          <div className="row">
            <input aria-label="Focus minutes" value={focusMin} onChange={(e) => setFocusMin(e.target.value)} inputMode="numeric" />
            <button type="button" onClick={() => {
              const m = parseInt(focusMin, 10);
              if (!Number.isFinite(m) || m < 1 || m > 180) { setAlarmNote('Focus 1–180 minutes ke darmiyan hona chahiye.'); return; }
              void reserve('tool_focus').then((ok) => { if (ok) setFocus(toolsS2().startFocus(m, 5)); });
            }}>Start focus</button>
            <button type="button" onClick={() => setFocus(toolsS2().stopFocus())}>Stop</button>
          </div>
        </>
      )}

      <h3>Date Calculator</h3>
      {visibility['tool_date_calculator']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_date_calculator']!.message!} />
      ) : (
        <div className="row">
          <input aria-label="From date" type="date" value={fromDate} onChange={(e) => { reserveOnce('tool_date_calculator'); setFromDate(e.target.value); }} />
          <input aria-label="To date" type="date" value={toDate} onChange={(e) => { reserveOnce('tool_date_calculator'); setToDate(e.target.value); }} />
          <span>{dateDiff === null ? 'Dono tareekhen YYYY-MM-DD mein dein.' : `${Math.abs(dateDiff)} din`}</span>
        </div>
      )}

      <h3>Age Calculator</h3>
      {visibility['tool_age_calculator']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_age_calculator']!.message!} />
      ) : (
        <div className="row">
          <input aria-label="Date of birth" type="date" value={birth} onChange={(e) => { reserveOnce('tool_age_calculator'); setBirth(e.target.value); }} />
          <span>{age ? `${age.years} saal, ${age.months} mahine, ${age.days} din` : 'Date of birth ghalat hai.'}</span>
        </div>
      )}

      <h3>Time Zone Converter</h3>
      {visibility['tool_timezone_converter']?.blocked ? (
        <FeatureDisabledNotice message={visibility['tool_timezone_converter']!.message!} />
      ) : (
        <div className="row">
          <input aria-label="Time to convert" value={tzTime} onChange={(e) => { reserveOnce('tool_timezone_converter'); setTzTime(e.target.value); }} />
          <select aria-label="From zone" value={tzFrom} onChange={(e) => { reserveOnce('tool_timezone_converter'); setTzFrom(e.target.value); }}>
            {WORLD_CITIES.map((c) => <option key={c.timeZone + c.label} value={c.timeZone}>{c.label} ({c.timeZone})</option>)}
          </select>
          <span>→</span>
          <select aria-label="To zone" value={tzTo} onChange={(e) => { reserveOnce('tool_timezone_converter'); setTzTo(e.target.value); }}>
            {WORLD_CITIES.map((c) => <option key={c.timeZone + c.label} value={c.timeZone}>{c.label} ({c.timeZone})</option>)}
          </select>
          <span>{tzConverted ?? 'Waqt ya zone ghalat hai.'}</span>
        </div>
      )}
    </section>
  );
}
