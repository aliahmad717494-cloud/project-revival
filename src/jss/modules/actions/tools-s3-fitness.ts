// @ts-nocheck
/**
 * Tools §AG Stream 3 — voice actions, fitness & health (#19–#27).
 *
 * COORDINATOR WIRING: export TOOLS_S3_ACTIONS is assembled in
 * tools-s3-registry.ts; the coordinator registers each definition in
 * registry.ts and adds the kinds to parser.ts (see tools-s3-intents.ts).
 *
 * Honest limits (binding):
 * - #22 Heart rate: ALWAYS `unavailable` — no heart-rate sensor is
 *   readable from the web app, and a number must never be invented.
 * - #24 Exercise counting is MANUAL tap/voice only — no camera AI.
 * - #25 Sleep is a MANUAL log (+ 7-day average from your own logs);
 *   automatic sleep detection is honestly unavailable in the web app.
 * - #21/#25 server logs reuse the existing health-logs API
 *   (POST /api/v1/health/logs, GET /api/v1/health/summary) with the
 *   same local device email the panels use.
 */

import { LOCAL_DEVICE_EMAIL } from '../ai/http-client';
import type { ActionContext, ActionDefinition, ActionOutcome } from './types';
import {
  calculateBmi,
  calculateCalories,
  calculateWaterIntake,
  calculatePace,
  type ActivityLevel,
} from '../tools-s3/calculations';
import {
  addExerciseReps,
  getExerciseCount,
  addBodyMeasurement,
  addHeartRateReading,
} from '../tools-s3/client-gate';
import { TOOLS_S3_STRINGS, toolLang } from './tools-s3-strings';
import {
  numSlot,
  strSlot,
  slotsOf,
  langOf,
  invalidNeed,
  doneMessage,
  gateVoiceUse,
  infoBase,
  fetchJson,
  fmtNum,
} from './tools-s3-common';
import type { ToolS3Kind } from './tools-s3-intents';

const ACTIVITY_WORDS: Record<string, ActivityLevel> = {
  sedentary: 'sedentary',
  light: 'light',
  moderate: 'moderate',
  active: 'active',
  very_active: 'very_active',
  veryactive: 'very_active',
  extra: 'very_active',
};

const EXERCISE_ALIASES: Record<string, string> = {
  pushup: 'push-ups',
  'push-up': 'push-ups',
  pushups: 'push-ups',
  'push-ups': 'push-ups',
  push: 'push-ups',
  squat: 'squats',
  squats: 'squats',
  situp: 'sit-ups',
  'sit-up': 'sit-ups',
  situps: 'sit-ups',
  'sit-ups': 'sit-ups',
  'jumping jack': 'jumping jacks',
  'jumping-jack': 'jumping jacks',
  jumpingjack: 'jumping jacks',
};

const MEASUREMENT_PARTS: Record<string, string> = {
  waist: 'waist',
  kamar: 'waist',
  chest: 'chest',
  seena: 'chest',
  arm: 'arm',
  bicep: 'arm',
  baazu: 'arm',
  hip: 'hip',
  thigh: 'thigh',
  raan: 'thigh',
  neck: 'neck',
  gardan: 'neck',
};

function kindOf(cmd: unknown): ToolS3Kind {
  return String(slotsOf(cmd).kind ?? '') as ToolS3Kind;
}

function badKind(kind: ToolS3Kind): ActionOutcome {
  return { status: 'invalid', message: `Not a ${kind} command.` };
}

function localEmail(ctx: ActionContext): string {
  // Same local device email the panels use (SectionKit.resolveEmail).
  void ctx;
  return LOCAL_DEVICE_EMAIL;
}

async function postHealthLog(
  ctx: ActionContext,
  kind: 'water_ml' | 'sleep_minutes',
  value: number,
): Promise<{ ok: boolean; status: number }> {
  try {
    const res = await fetchJson(ctx, `${infoBase(ctx)}/health/logs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(ctx.csrfToken ? { 'X-CSRF-Token': ctx.csrfToken } : {}),
      },
      body: JSON.stringify({ user_email: localEmail(ctx), kind, value, source: 'user-entered' }),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

async function getHealthSummary(
  ctx: ActionContext,
): Promise<{ ok: boolean; body: Record<string, unknown> | null }> {
  try {
    const res = await fetchJson(
      ctx,
      `${infoBase(ctx)}/health/summary?user_email=${encodeURIComponent(localEmail(ctx))}&range=7d`,
    );
    return { ok: res.ok, body: (res.body ?? null) as Record<string, unknown> | null };
  } catch {
    return { ok: false, body: null };
  }
}

function sleepMinutesText(lang: ReturnType<typeof toolLang>, avg: number | null, entries: number): string {
  if (avg === null || entries === 0) {
    return lang === 'en'
      ? 'No sleep logged in the last 7 days. Say "slept 7 hours" to log last night.'
      : lang === 'ur'
        ? 'پچھلے 7 دنوں میں کوئی نیند درج نہیں ہے۔ گزشتہ رات درج کرنے کے لیے کہیں "slept 7 hours"۔'
        : 'Pichle 7 dinon mein koi neend darj nahi hai. Guzishta raat darj karne ke liye kahein "slept 7 hours".';
  }
  const hours = Math.round((avg / 60) * 10) / 10;
  return lang === 'en'
    ? `Your average sleep over the last 7 days is ${hours} hours a night, from ${entries} logged ${entries === 1 ? 'night' : 'nights'}.`
    : lang === 'ur'
      ? `پچھلے 7 دنوں میں آپ کی اوسط نیند ${hours} گھنٹے فی رات ہے، ${entries} درج شدہ راتوں سے۔`
      : `Pichle 7 dinon mein aap ki average neend ${hours} ghante fee raat hai, ${entries} darj shudah raaton se.`;
}

export const toolsS3FitnessActions: ActionDefinition[] = [
  {
    name: 'tool_bmi',
    intents: ['tool_bmi' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_bmi') return badKind('tool_bmi');
      const weightKg = numSlot(cmd, 'weightKg');
      const heightCm = numSlot(cmd, 'heightCm');
      if (weightKg === undefined || heightCm === undefined) return invalidNeed('tool_bmi', ctx);
      const gated = gateVoiceUse('tool_bmi', 'BMI Calculator', ctx);
      if (gated) return gated;
      try {
        const r = calculateBmi({ weightKg, heightCm });
        return doneMessage('tool_bmi', ctx, [
          fmtNum(r.bmi),
          r.categoryLabel,
          fmtNum(r.healthyWeightRangeKg.min),
          fmtNum(r.healthyWeightRangeKg.max),
        ]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid BMI input.' };
      }
    },
  },
  {
    name: 'tool_calorie',
    intents: ['tool_calorie' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_calorie') return badKind('tool_calorie');
      const weightKg = numSlot(cmd, 'weightKg');
      const heightCm = numSlot(cmd, 'heightCm');
      const ageYears = numSlot(cmd, 'ageYears');
      const sexRaw = strSlot(cmd, 'sex');
      if (weightKg === undefined || heightCm === undefined || ageYears === undefined) {
        return invalidNeed('tool_calorie', ctx);
      }
      const sex = sexRaw === 'male' || sexRaw === 'female' ? sexRaw : undefined;
      if (!sex) return invalidNeed('tool_calorie', ctx);
      const activityRaw = (strSlot(cmd, 'activity') ?? '').toLowerCase().replace(/[\s-]+/g, '_');
      // Default is moderate — stated in the reply, never hidden.
      const activity: ActivityLevel = ACTIVITY_WORDS[activityRaw] ?? 'moderate';
      const activityAssumed = ACTIVITY_WORDS[activityRaw] === undefined;
      const gated = gateVoiceUse('tool_calorie', 'Calorie Calculator', ctx);
      if (gated) return gated;
      try {
        const r = calculateCalories({ sex, weightKg, heightCm, ageYears, activity });
        const lang = langOf(ctx);
        const activityLabel =
          lang === 'en'
            ? r.activity
            : lang === 'ur'
              ? r.activity
              : r.activity;
        const base = doneMessage('tool_calorie', ctx, [
          fmtNum(r.bmrKcal),
          activityLabel,
          fmtNum(r.maintenanceKcal),
        ]);
        if (base.status === 'done_locally' && activityAssumed) {
          const note =
            lang === 'en'
              ? ' (Assuming moderate activity — say light, active or very active to change it.)'
              : lang === 'ur'
                ? ' (معتدل سرگرمی فرض کی گئی ہے — تبدیل کرنے کے لیے light، active یا very active کہیں۔)'
                : ' (Moderate activity farz ki gayi hai — badalne ke liye light, active ya very active kahein.)';
          return { ...base, message: base.message + note };
        }
        return base;
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid calorie input.' };
      }
    },
  },
  {
    name: 'tool_water',
    intents: ['tool_water' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: false,
    run: async (cmd, ctx): Promise<ActionOutcome> => {
      if (kindOf(cmd) !== 'tool_water') return badKind('tool_water');
      const lang = langOf(ctx);
      const action = strSlot(cmd, 'action') ?? (numSlot(cmd, 'ml') !== undefined ? 'log' : numSlot(cmd, 'weightKg') !== undefined ? 'target' : 'today');
      if (action === 'target') {
        const weightKg = numSlot(cmd, 'weightKg');
        if (weightKg === undefined) return invalidNeed('tool_water', ctx);
        const gated = gateVoiceUse('tool_water', 'Water Intake Tracker', ctx);
        if (gated) return gated;
        try {
          const r = calculateWaterIntake({ weightKg });
          const msg =
            lang === 'en'
              ? `Your daily water target is about ${fmtNum(r.mlPerDay)} ml — around ${fmtNum(r.glassesPerDay)} glasses. ${r.note}`
              : lang === 'ur'
                ? `آپ کا روزانہ پانی کا ہدف تقریباً ${fmtNum(r.mlPerDay)} ملی لیٹر ہے — تقریباً ${fmtNum(r.glassesPerDay)} گلاس۔ ${r.note}`
                : `Aap ka rozana paani ka target taqreeban ${fmtNum(r.mlPerDay)} ml hai — taqreeban ${fmtNum(r.glassesPerDay)} glass. ${r.note}`;
          return { status: 'done_locally', message: msg };
        } catch (e) {
          return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid water target input.' };
        }
      }
      if (action === 'log') {
        const ml = numSlot(cmd, 'ml');
        if (ml === undefined) return invalidNeed('tool_water', ctx);
        if (ml <= 0 || ml > 10000) return { status: 'invalid', message: 'Water amount must be from 1 to 10000 ml.' };
        const gated = gateVoiceUse('tool_water', 'Water Intake Tracker', ctx);
        if (gated) return gated;
        const posted = await postHealthLog(ctx, 'water_ml', ml);
        if (!posted.ok) {
          return {
            status: 'unavailable',
            message:
              lang === 'en'
                ? 'I could not save that drink — the chat server is unreachable right now. Try again when the server is running.'
                : lang === 'ur'
                  ? 'میں یہ پانی محفوظ نہیں کر سکا — چیٹ سرور ابھی دستیاب نہیں ہے۔ سرور چلنے پر دوبارہ کوشش کریں۔'
                  : 'Main yeh paani save nahi kar saka — chat server abhi dastiyab nahi hai. Server chalne par dobara koshish karein.',
          };
        }
        const msg =
          lang === 'en'
            ? `Logged ${fmtNum(ml)} ml of water.`
            : lang === 'ur'
              ? `${fmtNum(ml)} ملی لیٹر پانی درج کر لیا۔`
              : `${fmtNum(ml)} ml paani darj kar liya.`;
        return { status: 'done_locally', message: msg };
      }
      // today
      const gated = gateVoiceUse('tool_water', 'Water Intake Tracker', ctx);
      if (gated) return gated;
      const summary = await getHealthSummary(ctx);
      if (!summary.ok || !summary.body) {
        return {
          status: 'unavailable',
          message:
            lang === 'en'
              ? 'I could not read today’s water total — the chat server is unreachable right now.'
              : lang === 'ur'
                ? 'میں آج کی پانی کی مقدار نہیں پڑھ سکا — چیٹ سرور ابھی دستیاب نہیں ہے۔'
                : 'Main aaj ki paani ki miqdar nahi parh saka — chat server abhi dastiyab nahi hai.',
        };
      }
      const water = summary.body.waterMl as { total?: number | null; entries?: number } | undefined;
      const total = typeof water?.total === 'number' ? water.total : null;
      const msg =
        total === null
          ? lang === 'en'
            ? 'No water logged today yet. Say "500 ml water" to log a drink.'
            : lang === 'ur'
              ? 'آج ابھی کوئی پانی درج نہیں ہے۔ پینے کا اندراج کے لیے کہیں "500 ml water"۔'
              : 'Aaj abhi koi paani darj nahi hai. Peene ka indraj ke liye kahein "500 ml water".'
          : lang === 'en'
            ? `You have logged ${fmtNum(total)} ml of water today.`
            : lang === 'ur'
              ? `آپ نے آج ${fmtNum(total)} ملی لیٹر پانی درج کیا ہے۔`
              : `Aap ne aaj ${fmtNum(total)} ml paani darj kiya hai.`;
      return { status: 'done_locally', message: msg };
    },
  },
  {
    name: 'tool_heart_rate',
    intents: ['tool_heart_rate' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_heart_rate') return badKind('tool_heart_rate');
      // A stated number is logged ONLY as a reading the user took on
      // their own watch — the reply says so explicitly. A bare ask for
      // a measurement is honest-unavailable: no sensor, never a guess.
      const bpm = numSlot(cmd, 'bpm');
      if (bpm !== undefined) {
        const gated = gateVoiceUse('tool_heart_rate', 'Heart Rate Tracker', ctx);
        if (gated) return gated;
        try {
          addHeartRateReading({ bpm });
        } catch (e) {
          return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid heart rate.' };
        }
        const lang = langOf(ctx);
        const msg =
          lang === 'en'
            ? `Logged ${fmtNum(bpm)} bpm as the reading you gave me from your own device — I did not measure this myself; this app has no heart-rate sensor.`
            : lang === 'ur'
              ? `${fmtNum(bpm)} بی پی ایم آپ کی دی گئی ریڈنگ کے طور پر درج کر لی گئی ہے — میں نے یہ خود نہیں ناپی؛ اس ایپ میں کوئی ہارٹ ریٹ سینسر نہیں ہے۔`
              : `${fmtNum(bpm)} bpm aap ki di gayi reading ke tor par darj kar li gayi hai — main ne yeh khud nahi naapi; is app mein koi heart-rate sensor nahi hai.`;
        return { status: 'done_locally', message: msg };
      }
      // Not counted against the Free limit — no feature use happened.
      return { status: 'unavailable', message: TOOLS_S3_STRINGS.tool_heart_rate.unavailable![langOf(ctx)] };
    },
  },
  {
    name: 'tool_workout',
    intents: ['tool_workout' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_workout') return badKind('tool_workout');
      const lang = langOf(ctx);
      const exercise = (strSlot(cmd, 'exercise') ?? 'workout').slice(0, 40);
      const sets = numSlot(cmd, 'sets') ?? 3;
      const repsPerSet = numSlot(cmd, 'repsPerSet') ?? 12;
      const restSeconds = numSlot(cmd, 'restSeconds') ?? 60;
      if (!Number.isInteger(sets) || sets < 1 || sets > 50) {
        return { status: 'invalid', message: 'Sets must be a whole number from 1 to 50.' };
      }
      if (!Number.isInteger(repsPerSet) || repsPerSet < 1 || repsPerSet > 1000) {
        return { status: 'invalid', message: 'Reps per set must be a whole number from 1 to 1000.' };
      }
      if (!Number.isInteger(restSeconds) || restSeconds < 0 || restSeconds > 3600) {
        return { status: 'invalid', message: 'Rest must be a whole number from 0 to 3600 seconds.' };
      }
      const gated = gateVoiceUse('tool_workout', 'Workout Timer', ctx);
      if (gated) return gated;
      // ~3 seconds per rep is a planning estimate, labelled as such.
      const workSeconds = sets * repsPerSet * 3;
      const totalMinutes = Math.round(((workSeconds + (sets - 1) * restSeconds) / 60) * 10) / 10;
      const msg =
        lang === 'en'
          ? `Workout plan: ${sets} sets of ${repsPerSet} ${exercise}, ${restSeconds} seconds rest between sets — about ${totalMinutes} minutes in total. Start the timer in the Tools panel to run it.`
          : lang === 'ur'
            ? `ورک آؤٹ منصوبہ: ${exercise} کے ${sets} سیٹ، ہر سیٹ میں ${repsPerSet}، سیٹوں کے درمیان ${restSeconds} سیکنڈ آرام — کل تقریباً ${totalMinutes} منٹ۔ چلانے کے لیے ٹولز پینل میں ٹائمر شروع کریں۔`
            : `Workout plan: ${exercise} ke ${sets} sets, har set mein ${repsPerSet}, seton ke darmiyan ${restSeconds} second araam — kul taqreeban ${totalMinutes} minute. Chalane ke liye Tools panel mein timer start karein.`;
      return { status: 'done_locally', message: msg };
    },
  },
  {
    name: 'tool_exercise',
    intents: ['tool_exercise' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_exercise') return badKind('tool_exercise');
      const lang = langOf(ctx);
      const rawExercise = (strSlot(cmd, 'exercise') ?? '').toLowerCase().trim();
      const reps = numSlot(cmd, 'reps');
      if (!rawExercise) return invalidNeed('tool_exercise', ctx);
      if (rawExercise === 'plank') {
        return {
          status: 'invalid',
          message:
            lang === 'en'
              ? 'Plank is timed, not counted in reps — use the Workout Timer in the Tools panel for planks.'
              : lang === 'ur'
                ? 'پلینک وقت سے ہوتا ہے، گنتی سے نہیں — پلینک کے لیے ٹولز پینل میں ورک آؤٹ ٹائمر استعمال کریں۔'
                : 'Plank waqt se hota hai, ginti se nahi — plank ke liye Tools panel mein Workout Timer istemal karein.',
        };
      }
      const exercise = EXERCISE_ALIASES[rawExercise] ?? rawExercise.slice(0, 40);
      if (reps === undefined) return invalidNeed('tool_exercise', ctx);
      const gated = gateVoiceUse('tool_exercise', 'Exercise Counter', ctx);
      if (gated) return gated;
      try {
        const counted = addExerciseReps(exercise, reps);
        const today = getExerciseCount(exercise);
        void counted;
        return doneMessage('tool_exercise', ctx, [fmtNum(reps), exercise, fmtNum(today.count)]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid exercise count.' };
      }
    },
  },
  {
    name: 'tool_sleep',
    intents: ['tool_sleep' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: false,
    run: async (cmd, ctx): Promise<ActionOutcome> => {
      if (kindOf(cmd) !== 'tool_sleep') return badKind('tool_sleep');
      const lang = langOf(ctx);
      const action = strSlot(cmd, 'action') ?? (numSlot(cmd, 'hours') !== undefined ? 'log' : 'today');
      if (action === 'log') {
        const hours = numSlot(cmd, 'hours');
        if (hours === undefined) return invalidNeed('tool_sleep', ctx);
        if (hours <= 0 || hours > 24) return { status: 'invalid', message: 'Sleep hours must be from 0 to 24.' };
        const gated = gateVoiceUse('tool_sleep', 'Sleep Tracker', ctx);
        if (gated) return gated;
        const minutes = Math.round(hours * 60);
        const posted = await postHealthLog(ctx, 'sleep_minutes', minutes);
        if (!posted.ok) {
          return {
            status: 'unavailable',
            message:
              lang === 'en'
                ? 'I could not save that sleep log — the chat server is unreachable right now. Try again when the server is running.'
                : lang === 'ur'
                  ? 'میں یہ نیند محفوظ نہیں کر سکا — چیٹ سرور ابھی دستیاب نہیں ہے۔ سرور چلنے پر دوبارہ کوشش کریں۔'
                  : 'Main yeh neend save nahi kar saka — chat server abhi dastiyab nahi hai. Server chalne par dobara koshish karein.',
          };
        }
        const msg =
          lang === 'en'
            ? `Logged ${fmtNum(hours)} hours of sleep.`
            : lang === 'ur'
              ? `${fmtNum(hours)} گھنٹے نیند درج کر لی۔`
              : `${fmtNum(hours)} ghante neend darj kar li.`;
        return { status: 'done_locally', message: msg };
      }
      const gated = gateVoiceUse('tool_sleep', 'Sleep Tracker', ctx);
      if (gated) return gated;
      const summary = await getHealthSummary(ctx);
      if (!summary.ok || !summary.body) {
        return {
          status: 'unavailable',
          message:
            lang === 'en'
              ? 'I could not read your sleep logs — the chat server is unreachable right now.'
              : lang === 'ur'
                ? 'میں آپ کی نیند کے ریکارڈ نہیں پڑھ سکا — چیٹ سرور ابھی دستیاب نہیں ہے۔'
                : 'Main aap ki neend ke record nahi parh saka — chat server abhi dastiyab nahi hai.',
        };
      }
      const sleep = summary.body.sleepMinutes as { average?: number | null; entries?: number } | undefined;
      return {
        status: 'done_locally',
        message: sleepMinutesText(lang, typeof sleep?.average === 'number' ? sleep.average : null, sleep?.entries ?? 0),
      };
    },
  },
  {
    name: 'tool_pace',
    intents: ['tool_pace' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_pace') return badKind('tool_pace');
      const distanceKm = numSlot(cmd, 'distanceKm');
      const minutes = numSlot(cmd, 'minutes');
      const seconds = numSlot(cmd, 'seconds') ?? 0;
      if (distanceKm === undefined || minutes === undefined) return invalidNeed('tool_pace', ctx);
      const gated = gateVoiceUse('tool_pace', 'Pace Calculator', ctx);
      if (gated) return gated;
      try {
        const r = calculatePace({ distanceKm, minutes, seconds });
        return doneMessage('tool_pace', ctx, [r.paceText, fmtNum(r.speedKmh)]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid pace input.' };
      }
    },
  },
  {
    name: 'tool_measurements',
    intents: ['tool_measurements' as never],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: (cmd, ctx): ActionOutcome => {
      if (kindOf(cmd) !== 'tool_measurements') return badKind('tool_measurements');
      const rawPart = (strSlot(cmd, 'part') ?? '').toLowerCase().trim();
      const valueCm = numSlot(cmd, 'valueCm');
      if (!rawPart || valueCm === undefined) return invalidNeed('tool_measurements', ctx);
      const part = MEASUREMENT_PARTS[rawPart] ?? rawPart.slice(0, 40);
      const gated = gateVoiceUse('tool_measurements', 'Body Measurement Tracker', ctx);
      if (gated) return gated;
      try {
        const entry = addBodyMeasurement({ part, valueCm });
        return doneMessage('tool_measurements', ctx, [entry.part, fmtNum(entry.valueCm), entry.date]);
      } catch (e) {
        return { status: 'invalid', message: e instanceof Error ? e.message : 'Invalid measurement.' };
      }
    },
  },
];
