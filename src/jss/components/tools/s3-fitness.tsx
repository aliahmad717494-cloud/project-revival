// @ts-nocheck
/**
 * Tools §AG Stream 3 — fitness & health panels (#19–#27).
 *
 * Honest limits shown in the UI:
 * - #22 Heart rate: the app cannot measure it (no sensor). The panel
 *   only logs a reading YOU took on your own watch/band, labelled as
 *   such — never a number the app invented.
 * - #24 Exercise counting is manual tap/voice only — no camera AI.
 * - #25 Sleep is a manual log (+ 7-day average from your own logs);
 *   automatic sleep detection is honestly unavailable in the web app.
 * - #21/#25 server logs reuse the existing health-logs API
 *   (POST /api/v1/health/logs, GET /api/v1/health/summary).
 * - Workout timer runs only while the tab is open (web); ~3 s/rep is
 *   a planning estimate, labelled as such.
 */

import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import type { SectionProps } from '../_shared/SectionKit';
import { resolveEmail, authHeaders, readBody } from '../_shared/SectionKit';
import {
  calculateBmi,
  calculateCalories,
  calculateWaterIntake,
  calculatePace,
  ACTIVITY_LABELS,
} from '../../modules/tools-s3/calculations';
import {
  addExerciseReps,
  getExerciseCount,
  resetExerciseCount,
  addBodyMeasurement,
  listBodyMeasurements,
  addHeartRateReading,
  listHeartRateReadings,
  saveWorkoutSession,
  listWorkoutSessions,
} from '../../modules/tools-s3/client-gate';
import { ToolCard, ToolForm, useToolGate, reqNum, optNum } from './s3-shared';

/** Planning estimate: ~3 seconds per rep. Exported for tests. */
export function planWorkout(input: { sets: number; repsPerSet: number; restSeconds: number }): {
  workSecondsPerSet: number;
  totalSeconds: number;
} {
  const workSecondsPerSet = input.repsPerSet * 3;
  const totalSeconds = input.sets * workSecondsPerSet + Math.max(0, input.sets - 1) * input.restSeconds;
  return { workSecondsPerSet, totalSeconds };
}

export function BmiPanel(props: SectionProps) {
  const gate = useToolGate('tool_bmi', 'BMI Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="BMI Calculator" testId="tool-bmi" note="Weight and height only — no data leaves your device for this calculation.">
      <ToolForm
        testId="tool-bmi"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate BMI"
        fields={[
          { key: 'weightKg', label: 'Weight (kg)' },
          { key: 'heightCm', label: 'Height (cm)' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const r = calculateBmi({ weightKg: reqNum(v, 'weightKg', 'Weight'), heightCm: reqNum(v, 'heightCm', 'Height') });
          return [
            `BMI: ${r.bmi} — ${r.categoryLabel}.`,
            `Healthy weight for your height: ${r.healthyWeightRangeKg.min} to ${r.healthyWeightRangeKg.max} kg.`,
          ];
        }}
      />
    </ToolCard>
  );
}

export function CaloriePanel(props: SectionProps) {
  const gate = useToolGate('tool_calorie', 'Calorie Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Calorie Calculator" testId="tool-calorie" note="Mifflin-St Jeor estimate — not a medical measurement.">
      <ToolForm
        testId="tool-calorie"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate calories"
        fields={[
          { key: 'sex', label: 'Sex', type: 'select', options: [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }] },
          { key: 'weightKg', label: 'Weight (kg)' },
          { key: 'heightCm', label: 'Height (cm)' },
          { key: 'ageYears', label: 'Age (years)' },
          {
            key: 'activity', label: 'Activity level', type: 'select',
            options: (Object.keys(ACTIVITY_LABELS) as Array<keyof typeof ACTIVITY_LABELS>).map((k) => ({ value: k, label: ACTIVITY_LABELS[k] })),
          },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const sex = v.sex === 'female' ? 'female' : v.sex === 'male' ? 'male' : undefined;
          if (!sex) throw new Error('Sex is required.');
          const activity = (v.activity || '') as 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
          if (!ACTIVITY_LABELS[activity]) throw new Error('Activity level is required.');
          const r = calculateCalories({
            sex,
            weightKg: reqNum(v, 'weightKg', 'Weight'),
            heightCm: reqNum(v, 'heightCm', 'Height'),
            ageYears: reqNum(v, 'ageYears', 'Age'),
            activity,
          });
          return [
            `BMR: about ${r.bmrKcal} calories/day.`,
            `To maintain your weight (${ACTIVITY_LABELS[activity]}): about ${r.maintenanceKcal} calories/day.`,
            r.note,
          ];
        }}
      />
    </ToolCard>
  );
}

export function WaterPanel(props: SectionProps) {
  const gate = useToolGate('tool_water', 'Water Intake Tracker', props);
  const [target, setTarget] = useState<string | null>(null);
  const [todayMl, setTodayMl] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weight, setWeight] = useState('');
  const [ml, setMl] = useState('');
  const fetchFn = props.fetchFn ?? globalThis.fetch;
  const base = props.baseUrl ?? getApiBaseUrl();

  const loadToday = async () => {
    try {
      const res = await fetchFn(
        `${base}/health/summary?user_email=${encodeURIComponent(resolveEmail(props.userEmail))}&range=7d`,
      );
      const body = await readBody(res as Response);
      const water = (body as Record<string, unknown> | null)?.waterMl as { total?: number | null } | undefined;
      setTodayMl(typeof water?.total === 'number' ? water.total : null);
    } catch {
      setTodayMl(null);
    }
  };

  useEffect(() => {
    if (!props.skipInitialLoad) void loadToday();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const calcTarget = () => {
    setError(null);
    if (!gate.check()) return;
    try {
      const w = Number(weight);
      if (!Number.isFinite(w) || w <= 0) throw new Error('Weight must be a positive number.');
      const r = calculateWaterIntake({ weightKg: w });
      setTarget(`Daily target: about ${r.mlPerDay} ml (around ${r.glassesPerDay} glasses of 250 ml). ${r.note}`);
      gate.recordUse();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not calculate the target.');
    }
  };

  const logDrink = async () => {
    setError(null);
    setMessage(null);
    if (!gate.check()) return;
    const amount = Number(ml);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000) {
      setError('Amount must be from 1 to 10000 ml.');
      return;
    }
    try {
      const res = await fetchFn(`${base}/health/logs`, {
        method: 'POST',
        headers: authHeaders(props.csrfToken, 'POST'),
        body: JSON.stringify({ user_email: resolveEmail(props.userEmail), kind: 'water_ml', value: amount, source: 'user-entered' }),
      });
      if (!res.ok) throw new Error('The chat server did not save that drink — is the server running?');
      setMessage(`Logged ${amount} ml of water.`);
      gate.recordUse();
      await loadToday();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that drink.');
    }
  };

  return (
    <ToolCard title="Water Intake Tracker" testId="tool-water" note="Target is guidance (35 ml/kg). Drinks are saved to the server health log; today’s total comes from your own logs only.">
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Weight (kg) — for your daily target</span>
        <input data-testid="tool-water-weight" type="number" value={weight} onChange={(e) => setWeight(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <button type="button" data-testid="tool-water-target" onClick={calcTarget} style={{ padding: '8px 14px', marginRight: 8 }}>Show my target</button>
      {target ? <p data-testid="tool-water-target-result">{target}</p> : null}
      <label style={{ display: 'block', margin: '12px 0 8px' }}>
        <span style={{ display: 'block', fontSize: 13 }}>Log a drink (ml)</span>
        <input data-testid="tool-water-ml" type="number" value={ml} onChange={(e) => setMl(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <button type="button" data-testid="tool-water-log" onClick={() => void logDrink()} style={{ padding: '8px 14px' }}>Log drink</button>
      <button type="button" data-testid="tool-water-refresh" onClick={() => void loadToday()} style={{ padding: '8px 14px', marginLeft: 8 }}>Refresh today</button>
      {todayMl !== null ? <p data-testid="tool-water-today">Today: {todayMl} ml logged.</p> : <p data-testid="tool-water-today">No water logged today yet.</p>}
      {message ? <p data-testid="tool-water-message">{message}</p> : null}
      {gate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{gate.blockedMessage}</p> : null}
      {error ? <p role="alert" style={{ color: '#a00' }}>{error}</p> : null}
    </ToolCard>
  );
}

export function HeartRatePanel(props: SectionProps) {
  // countServerUse: false — tool_heart_rate has no server key (it never
  // performs a measured use); the local mirror still applies.
  const gate = useToolGate('tool_heart_rate', 'Heart Rate Tracker', { ...props, countServerUse: false });
  const [bpm, setBpm] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readings, setReadings] = useState(() => listHeartRateReadings());

  const logReading = () => {
    setError(null);
    setMessage(null);
    if (!gate.check()) return;
    try {
      const value = Number(bpm);
      if (!Number.isInteger(value)) throw new Error('Heart rate must be a whole number of bpm.');
      const entry = addHeartRateReading({ bpm: value });
      setReadings(listHeartRateReadings());
      setMessage(`Logged ${entry.bpm} bpm as a reading you took on your own device — this app did not measure it.`);
      gate.recordUse();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that reading.');
    }
  };

  return (
    <ToolCard
      title="Heart Rate Tracker"
      testId="tool-heart-rate"
      note="Honest limit: this app cannot measure your heart rate — there is no heart-rate sensor a web app can read, and no number is ever guessed. Log a reading you took on your own smartwatch or band and it is stored, labelled with its source."
    >
      <p data-testid="tool-heart-rate-unavailable" style={{ fontSize: 13 }}>
        No live heart-rate measurement is available on this device. If you have a smartwatch or fitness band, read it there.
      </p>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Your watch reading (bpm)</span>
        <input data-testid="tool-heart-rate-bpm" type="number" value={bpm} onChange={(e) => setBpm(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <button type="button" data-testid="tool-heart-rate-log" onClick={logReading} style={{ padding: '8px 14px' }}>Log watch reading</button>
      {message ? <p data-testid="tool-heart-rate-message">{message}</p> : null}
      {gate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{gate.blockedMessage}</p> : null}
      {error ? <p role="alert" style={{ color: '#a00' }}>{error}</p> : null}
      {readings.length > 0 ? (
        <ul data-testid="tool-heart-rate-history">
          {readings.slice(0, 10).map((r) => (
            <li key={r.id}>
              {r.date}: {r.bpm} bpm ({r.source})
            </li>
          ))}
        </ul>
      ) : (
        <p>No readings logged yet.</p>
      )}
    </ToolCard>
  );
}

export function WorkoutPanel(props: SectionProps) {
  const gate = useToolGate('tool_workout', 'Workout Timer', props);
  const [exercise, setExercise] = useState('push-ups');
  const [sets, setSets] = useState('3');
  const [reps, setReps] = useState('12');
  const [rest, setRest] = useState('60');
  const [phase, setPhase] = useState<'idle' | 'work' | 'rest' | 'done'>('idle');
  const [setIndex, setSetIndex] = useState(1);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState(() => listWorkoutSessions());

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => {
        if (s > 1) return s - 1;
        return 0;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (!running || secondsLeft !== 0 || phase === 'idle' || phase === 'done') return;
    const totalSets = Number(sets) || 0;
    if (phase === 'work') {
      if (setIndex >= totalSets) {
        setPhase('done');
        setRunning(false);
        try {
          saveWorkoutSession({
            exercise,
            sets: totalSets,
            repsPerSet: Number(reps) || 0,
            restSeconds: Number(rest) || 0,
            completedSets: totalSets,
          });
          setHistory(listWorkoutSessions());
        } catch {
          /* History is best effort. */
        }
      } else {
        setPhase('rest');
        setSecondsLeft(Number(rest) || 0);
      }
    } else if (phase === 'rest') {
      const nextSet = setIndex + 1;
      setSetIndex(nextSet);
      setPhase('work');
      setSecondsLeft((Number(reps) || 0) * 3);
    }
  }, [secondsLeft, running, phase, setIndex, sets, reps, rest, exercise]);

  const start = () => {
    setError(null);
    if (!gate.check()) return;
    try {
      const plan = planWorkout({
        sets: Number(sets),
        repsPerSet: Number(reps),
        restSeconds: Number(rest),
      });
      if (!Number.isInteger(Number(sets)) || Number(sets) < 1 || Number(sets) > 50) throw new Error('Sets must be a whole number from 1 to 50.');
      setSetIndex(1);
      setPhase('work');
      setSecondsLeft(plan.workSecondsPerSet);
      setRunning(true);
      gate.recordUse();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the timer.');
    }
  };

  return (
    <ToolCard title="Workout Timer" testId="tool-workout" note="Sets + rest countdown. Runs only while this tab is open. Work time is a planning estimate (~3 seconds per rep).">
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Exercise</span>
        <input data-testid="tool-workout-exercise" type="text" value={exercise} onChange={(e) => setExercise(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Sets</span>
        <input data-testid="tool-workout-sets" type="number" value={sets} onChange={(e) => setSets(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Reps per set</span>
        <input data-testid="tool-workout-reps" type="number" value={reps} onChange={(e) => setReps(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Rest between sets (seconds)</span>
        <input data-testid="tool-workout-rest" type="number" value={rest} onChange={(e) => setRest(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      {phase === 'idle' ? (
        <button type="button" data-testid="tool-workout-start" onClick={start} style={{ padding: '8px 14px' }}>Start workout</button>
      ) : (
        <>
          <p data-testid="tool-workout-status">
            {phase === 'done' ? 'Workout complete.' : `${phase === 'work' ? 'Work' : 'Rest'} — set ${setIndex} of ${sets}, ${secondsLeft}s left.`}
          </p>
          {phase !== 'done' ? (
            <button type="button" data-testid="tool-workout-pause" onClick={() => setRunning((r) => !r)} style={{ padding: '8px 14px', marginRight: 8 }}>
              {running ? 'Pause' : 'Resume'}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="tool-workout-reset"
            onClick={() => { setPhase('idle'); setRunning(false); setSetIndex(1); setSecondsLeft(0); }}
            style={{ padding: '8px 14px' }}
          >
            Reset
          </button>
        </>
      )}
      {gate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{gate.blockedMessage}</p> : null}
      {error ? <p role="alert" style={{ color: '#a00' }}>{error}</p> : null}
      {history.length > 0 ? (
        <ul data-testid="tool-workout-history">
          {history.slice(0, 5).map((w) => (
            <li key={w.id}>
              {w.date}: {w.exercise} — {w.completedSets}/{w.sets} sets × {w.repsPerSet} reps, {w.restSeconds}s rest
            </li>
          ))}
        </ul>
      ) : null}
    </ToolCard>
  );
}

const EXERCISES = ['push-ups', 'squats', 'sit-ups', 'jumping jacks'];

export function ExercisePanel(props: SectionProps) {
  const gate = useToolGate('tool_exercise', 'Exercise Counter', props);
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(EXERCISES.map((e) => [e, getExerciseCount(e).count])),
  );
  const [error, setError] = useState<string | null>(null);

  const add = (exercise: string, n: number) => {
    setError(null);
    if (!gate.check()) return;
    try {
      const c = addExerciseReps(exercise, n);
      setCounts((prev) => ({ ...prev, [exercise]: c.count }));
      gate.recordUse();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not count that.');
    }
  };

  const reset = (exercise: string) => {
    resetExerciseCount(exercise);
    setCounts((prev) => ({ ...prev, [exercise]: 0 }));
  };

  return (
    <ToolCard title="Exercise Counter" testId="tool-exercise" note="Manual tap counting only — no camera AI. Counts are for today, on this device.">
      {EXERCISES.map((e) => (
        <div key={e} style={{ marginBottom: 10 }} data-testid={`tool-exercise-${e}`}>
          <strong>{e}</strong>: <span data-testid={`tool-exercise-${e}-count`}>{counts[e] ?? 0}</span> today
          <div>
            {[1, 5, 10].map((n) => (
              <button key={n} type="button" data-testid={`tool-exercise-${e}-plus-${n}`} onClick={() => add(e, n)} style={{ padding: '6px 10px', marginRight: 6, marginTop: 4 }}>
                +{n}
              </button>
            ))}
            <button type="button" data-testid={`tool-exercise-${e}-reset`} onClick={() => reset(e)} style={{ padding: '6px 10px', marginTop: 4 }}>Reset</button>
          </div>
        </div>
      ))}
      {gate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{gate.blockedMessage}</p> : null}
      {error ? <p role="alert" style={{ color: '#a00' }}>{error}</p> : null}
    </ToolCard>
  );
}

export function SleepPanel(props: SectionProps) {
  const gate = useToolGate('tool_sleep', 'Sleep Tracker', props);
  const [hours, setHours] = useState('');
  const [average, setAverage] = useState<number | null>(null);
  const [entries, setEntries] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchFn = props.fetchFn ?? globalThis.fetch;
  const base = props.baseUrl ?? getApiBaseUrl();

  const loadSummary = async () => {
    try {
      const res = await fetchFn(
        `${base}/health/summary?user_email=${encodeURIComponent(resolveEmail(props.userEmail))}&range=7d`,
      );
      const body = await readBody(res as Response);
      const sleep = (body as Record<string, unknown> | null)?.sleepMinutes as { average?: number | null; entries?: number } | undefined;
      setAverage(typeof sleep?.average === 'number' ? sleep.average : null);
      setEntries(sleep?.entries ?? 0);
    } catch {
      setAverage(null);
      setEntries(0);
    }
  };

  useEffect(() => {
    if (!props.skipInitialLoad) void loadSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logSleep = async () => {
    setError(null);
    setMessage(null);
    if (!gate.check()) return;
    const h = Number(hours);
    if (!Number.isFinite(h) || h <= 0 || h > 24) {
      setError('Hours must be from 0 to 24.');
      return;
    }
    try {
      const res = await fetchFn(`${base}/health/logs`, {
        method: 'POST',
        headers: authHeaders(props.csrfToken, 'POST'),
        body: JSON.stringify({ user_email: resolveEmail(props.userEmail), kind: 'sleep_minutes', value: Math.round(h * 60), source: 'user-entered' }),
      });
      if (!res.ok) throw new Error('The chat server did not save that log — is the server running?');
      setMessage(`Logged ${h} hours of sleep.`);
      gate.recordUse();
      await loadSummary();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that log.');
    }
  };

  return (
    <ToolCard title="Sleep Tracker" testId="tool-sleep" note="Manual log only — the web app cannot detect sleep automatically. Average comes from your own logs of the last 7 days.">
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Hours slept last night</span>
        <input data-testid="tool-sleep-hours" type="number" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <button type="button" data-testid="tool-sleep-log" onClick={() => void logSleep()} style={{ padding: '8px 14px' }}>Log sleep</button>
      {average !== null ? (
        <p data-testid="tool-sleep-average">7-day average: {(Math.round((average / 60) * 10) / 10).toString()} hours/night ({entries} logged nights).</p>
      ) : (
        <p data-testid="tool-sleep-average">No sleep logged in the last 7 days.</p>
      )}
      {message ? <p data-testid="tool-sleep-message">{message}</p> : null}
      {gate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{gate.blockedMessage}</p> : null}
      {error ? <p role="alert" style={{ color: '#a00' }}>{error}</p> : null}
    </ToolCard>
  );
}

export function PacePanel(props: SectionProps) {
  const gate = useToolGate('tool_pace', 'Pace Calculator', props);
  const [error, setError] = useState<string | null>(null);
  return (
    <ToolCard title="Pace Calculator" testId="tool-pace" note="Minutes per kilometre + km/h from distance and time.">
      <ToolForm
        testId="tool-pace"
        gate={gate}
        error={error}
        setError={setError}
        submitLabel="Calculate pace"
        fields={[
          { key: 'distanceKm', label: 'Distance (km)' },
          { key: 'minutes', label: 'Minutes' },
          { key: 'seconds', label: 'Seconds (optional)' },
        ]}
        resultLines={null}
        onCompute={(v) => {
          const r = calculatePace({
            distanceKm: reqNum(v, 'distanceKm', 'Distance'),
            minutes: reqNum(v, 'minutes', 'Minutes'),
            seconds: optNum(v, 'seconds', 0),
          });
          return [`Pace: ${r.paceText}.`, `Speed: ${r.speedKmh} km/h.`];
        }}
      />
    </ToolCard>
  );
}

export function MeasurementsPanel(props: SectionProps) {
  const gate = useToolGate('tool_measurements', 'Body Measurement Tracker', props);
  const [part, setPart] = useState('waist');
  const [valueCm, setValueCm] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState(() => listBodyMeasurements());

  const save = () => {
    setError(null);
    setMessage(null);
    if (!gate.check()) return;
    try {
      const value = Number(valueCm);
      if (!Number.isFinite(value) || value <= 0) throw new Error('Value must be a positive number of cm.');
      const entry = addBodyMeasurement({ part, valueCm: value });
      setList(listBodyMeasurements());
      setMessage(`Noted: ${entry.part} is ${entry.valueCm} cm on ${entry.date}.`);
      gate.recordUse();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that measurement.');
    }
  };

  return (
    <ToolCard title="Body Measurement Tracker" testId="tool-measurements" note="Your own measurements, stored on this device. Enter centimetres.">
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Body part</span>
        <select data-testid="tool-measurements-part" value={part} onChange={(e) => setPart(e.target.value)} style={{ width: '100%', padding: 6 }}>
          {['waist', 'chest', 'arm', 'hip', 'thigh', 'neck'].map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </label>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span style={{ display: 'block', fontSize: 13 }}>Value (cm)</span>
        <input data-testid="tool-measurements-value" type="number" step="0.1" value={valueCm} onChange={(e) => setValueCm(e.target.value)} style={{ width: '100%', padding: 6 }} />
      </label>
      <button type="button" data-testid="tool-measurements-save" onClick={save} style={{ padding: '8px 14px' }}>Save measurement</button>
      {message ? <p data-testid="tool-measurements-message">{message}</p> : null}
      {gate.blockedMessage ? <p role="alert" style={{ color: '#a00' }}>{gate.blockedMessage}</p> : null}
      {error ? <p role="alert" style={{ color: '#a00' }}>{error}</p> : null}
      {list.length > 0 ? (
        <ul data-testid="tool-measurements-history">
          {list.slice(0, 10).map((m) => (
            <li key={m.id}>{m.date}: {m.part} — {m.valueCm} cm</li>
          ))}
        </ul>
      ) : (
        <p>No measurements saved yet.</p>
      )}
    </ToolCard>
  );
}
