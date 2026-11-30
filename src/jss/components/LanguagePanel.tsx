// @ts-nocheck
/**
 * Language learning panel — P3 (Big round, Worker P3, 18 Nov 2026;
 * backlog §P P3).
 *
 * Teach ANY language: the user types any language (free text —
 * Spanish, Arabic, Japanese, French...), picks a current level
 * (complete beginner / A1..C2) and a target level, and a daily time
 * plan (minutes/day). The panel shows the estimated completion time
 * and date, a progress bar, today's tasks with checkboxes, and
 * pause / resume.
 *
 * HONESTY: every ETA is labelled an ESTIMATE — CEFR study-hour
 * guidance (A1 ~100h, A2 ~200h, B1 ~400h, B2 ~600h, C1 ~800h,
 * C2 ~1000h cumulative), not a guarantee. Lessons are structured
 * study tasks the user actually does; there is NO AI-generated
 * lesson content, NO audio and NO native-speaker tutor in this
 * build, and none is claimed. Progress counts only tasks the user
 * marks done. Finishing a plan means finishing the estimated study
 * hours — it is NOT a certificate.
 *
 * Server contract (server/lib/language-routes.js):
 *   POST /api/v1/language/plans
 *        { language, currentLevel, targetLevel, dailyMinutes } → 201 { plan, estimate, tasks }
 *   GET  /api/v1/language/plans            → { plans, count }
 *   GET  /api/v1/language/plans/:id        → { plan, progress }
 *   POST /api/v1/language/plans/:id/pause  → { plan }
 *   POST /api/v1/language/plans/:id/resume → { plan }
 *   GET  /api/v1/language/plans/:id/today  → { planId, dayNumber, tasks, planCompleted }
 *   GET  /api/v1/language/plans/:id/progress → { progress }
 *   POST /api/v1/language/plans/:id/tasks/:taskId/complete → { task, progress, plan, planCompleted }
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface LanguagePlan {
  id: string;
  language: string;
  currentLevel: string;
  targetLevel: string;
  dailyMinutes: number;
  totalHoursEstimate: number;
  status: 'active' | 'paused' | 'completed';
  estimate: {
    totalHours: number;
    remainingHours: number;
    days: number;
    completionDate: string;
    dailyMinutes: number;
    isEstimate: boolean;
    estimateNote: string;
  };
}

export interface LanguageTask {
  id: string;
  planId: string;
  dayNumber: number;
  title: string;
  kind: 'vocabulary' | 'grammar' | 'listening' | 'speaking' | 'review';
  minutes: number;
  status: 'pending' | 'done';
  completedAt: number | null;
}

export interface LanguageProgress {
  planId: string;
  language: string;
  tasksCompleted: number;
  tasksTotal: number;
  minutesDone: number;
  minutesTotal: number;
  percentComplete: number;
}

export interface LanguagePanelProps extends SectionProps {}

const LEVELS = ['beginner', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const TARGET_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const EMPTY_FORM = { language: '', currentLevel: 'beginner', targetLevel: 'A1', dailyMinutes: '30' };

const KIND_LABEL: Record<string, string> = {
  vocabulary: 'Vocabulary',
  grammar: 'Grammar',
  listening: 'Listening',
  speaking: 'Speaking',
  review: 'Review',
};

function levelLabel(level: string): string {
  return level === 'beginner' ? 'Complete beginner' : level;
}

export function LanguagePanel({
  baseUrl = getApiBaseUrl(),
  csrfToken,
  fetchFn,
  skipInitialLoad = false,
}: LanguagePanelProps) {
  const [plans, setPlans] = useState<LanguagePlan[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [todayTasks, setTodayTasks] = useState<LanguageTask[]>([]);
  const [todayDay, setTodayDay] = useState<number | null>(null);
  const [progress, setProgress] = useState<LanguageProgress | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/language/plans`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok) {
        setError(body?.error?.message ?? 'Language plans load nahi ho sake.');
        return;
      }
      const list: LanguagePlan[] = Array.isArray(body?.plans) ? body.plans : [];
      setPlans(list);
      if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn, selectedId]);

  const loadToday = useCallback(async (planId: string) => {
    const doFetch = fetchFn ?? fetch;
    try {
      const [todayRes, progressRes] = await Promise.all([
        doFetch(`${baseUrl}/language/plans/${encodeURIComponent(planId)}/today`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/language/plans/${encodeURIComponent(planId)}/progress`, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const todayBody = await readBody(todayRes);
      const progressBody = await readBody(progressRes);
      if (todayRes.ok) {
        setTodayTasks(Array.isArray(todayBody?.tasks) ? todayBody.tasks : []);
        setTodayDay(typeof todayBody?.dayNumber === 'number' ? todayBody.dayNumber : null);
        if (todayBody?.planCompleted) setNotice('Plan complete — you finished the estimated study hours.');
      } else {
        setError(todayBody?.error?.message ?? "Aaj ke tasks load nahi ho sake.");
      }
      if (progressRes.ok && progressBody?.progress) setProgress(progressBody.progress);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void loadPlans();
  }, [loadPlans, skipInitialLoad]);

  useEffect(() => {
    if (selectedId) void loadToday(selectedId);
  }, [selectedId, loadToday]);

  async function createPlan() {
    const minutes = Number(form.dailyMinutes);
    if (!form.language.trim()) {
      setError('Language likhain — koi bhi language, jaise Spanish, Arabic, Japanese ya French.');
      return;
    }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) {
      setError('Daily minutes 5 se 240 tak honi chahiye.');
      return;
    }
    if (LEVELS.indexOf(form.targetLevel) <= LEVELS.indexOf(form.currentLevel)) {
      setError('Target level current level se higher hona chahiye.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/language/plans`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          language: form.language.trim(),
          currentLevel: form.currentLevel,
          targetLevel: form.targetLevel,
          dailyMinutes: minutes,
        }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Plan nahi ban saka.');
        return;
      }
      setForm(EMPTY_FORM);
      setNotice('Plan ban gaya — roz ke tasks tayyar hain. ETA aik estimate hai, guarantee nahi.');
      await loadPlans();
      if (data?.plan?.id) {
        setSelectedId(data.plan.id);
        await loadToday(data.plan.id);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  async function completeTask(taskId: string, planId: string) {
    setCompletingId(taskId);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/language/plans/${encodeURIComponent(planId)}/tasks/${encodeURIComponent(taskId)}/complete`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Task done mark nahi ho saka.');
        return;
      }
      setNotice(data?.message ?? 'Task done — shabaash!');
      await loadToday(planId);
      await loadPlans();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setCompletingId(null);
    }
  }

  async function setPaused(planId: string, paused: boolean) {
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/language/plans/${encodeURIComponent(planId)}/${paused ? 'pause' : 'resume'}`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Plan update nahi ho saka.');
        return;
      }
      setNotice(paused ? 'Plan pause ho gaya.' : 'Plan dobara shuru ho gaya.');
      await loadPlans();
      await loadToday(planId);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  const selected = plans.find((p) => p.id === selectedId) ?? null;
  const pendingTasks = todayTasks.filter((t) => t.status === 'pending');
  const doneTasks = todayTasks.filter((t) => t.status === 'done');

  return (
    <section aria-label="Language learning" data-testid="language-panel">
      <h2>Language Learning</h2>
      <p>
        Koi bhi language seekhain — daily tasks, daily time plan aur estimated completion time ke saath.
        ETA aik <strong>estimate</strong> hai, guarantee nahi.
      </p>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loading && <p>Loading…</p>}

      <h3>New language plan</h3>
      <label>
        Language (any language)
        <input
          type="text"
          value={form.language}
          onChange={(e) => setForm({ ...form, language: e.target.value })}
          placeholder="e.g. Spanish, Arabic, Japanese, French"
          maxLength={100}
        />
      </label>
      <label>
        Current level
        <select value={form.currentLevel} onChange={(e) => setForm({ ...form, currentLevel: e.target.value })}>
          {LEVELS.map((l) => (
            <option key={l} value={l}>{levelLabel(l)}</option>
          ))}
        </select>
      </label>
      <label>
        Target level
        <select value={form.targetLevel} onChange={(e) => setForm({ ...form, targetLevel: e.target.value })}>
          {TARGET_LEVELS.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
      </label>
      <label>
        Daily minutes (5–240)
        <input
          type="number"
          min={5}
          max={240}
          value={form.dailyMinutes}
          onChange={(e) => setForm({ ...form, dailyMinutes: e.target.value })}
        />
      </label>
      <button type="button" onClick={() => void createPlan()} disabled={saving}>
        {saving ? 'Saving…' : 'Start learning'}
      </button>
      <p>
        CEFR guidance (estimate): A1 ~100h, A2 ~200h, B1 ~400h, B2 ~600h, C1 ~800h, C2 ~1000h.
      </p>

      {plans.length === 0 && !loading && (
        <p>No language plan yet — start one above to learn any language.</p>
      )}

      {plans.length > 0 && (
        <>
          <h3>Your plans</h3>
          <div role="tablist" aria-label="Language plans">
            {plans.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={p.id === selectedId}
                onClick={() => setSelectedId(p.id)}
              >
                {p.language} ({levelLabel(p.currentLevel)} → {p.targetLevel})
              </button>
            ))}
          </div>
        </>
      )}

      {selected && (
        <article key={selected.id}>
          <h4>
            {selected.language} — {levelLabel(selected.currentLevel)} → {selected.targetLevel}
            {' '}· {selected.status}
          </h4>
          <p>
            About {selected.estimate.days} days — estimate · estimated completion:{' '}
            {selected.estimate.completionDate} · {selected.dailyMinutes} min/day ·{' '}
            {selected.estimate.remainingHours} study hours left (estimate)
          </p>
          {progress && progress.planId === selected.id && (
            <div>
              <div
                role="progressbar"
                aria-valuenow={progress.percentComplete}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${selected.language} progress`}
                style={{ width: '100%', height: 12, background: '#e5e7eb', borderRadius: 6, overflow: 'hidden' }}
              >
                <div style={{ width: `${progress.percentComplete}%`, height: '100%', background: '#2563eb' }} />
              </div>
              <p>
                {progress.percentComplete}% complete — {progress.minutesDone} of {progress.minutesTotal} estimated
                minutes · {progress.tasksCompleted} of {progress.tasksTotal} tasks done
              </p>
            </div>
          )}
          {selected.status === 'active' && (
            <button type="button" onClick={() => void setPaused(selected.id, true)}>Pause plan</button>
          )}
          {selected.status === 'paused' && (
            <button type="button" onClick={() => void setPaused(selected.id, false)}>Resume plan</button>
          )}
          {selected.status === 'completed' && (
            <p>Plan complete — you finished the estimated study hours.</p>
          )}

          <h5>Today&apos;s tasks{todayDay ? ` — Day ${todayDay}` : ''}</h5>
          {selected.status === 'paused' ? (
            <p>Plan paused hai — tasks mark karne se pehle resume karain.</p>
          ) : todayTasks.length === 0 ? (
            <p>No tasks for today.</p>
          ) : (
            <ul>
              {todayTasks.map((task) => (
                <li key={task.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={task.status === 'done'}
                      disabled={task.status === 'done' || completingId === task.id}
                      onChange={() => void completeTask(task.id, selected.id)}
                    />
                    <strong>{KIND_LABEL[task.kind] ?? task.kind}</strong> · {task.minutes} min — {task.title}
                    {task.status === 'done' ? ' (done)' : ''}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {pendingTasks.length > 0 && (
            <p>{pendingTasks.length} task(s) left today ({pendingTasks.reduce((s, t) => s + t.minutes, 0)} min).</p>
          )}
          {doneTasks.length > 0 && todayTasks.length > 0 && pendingTasks.length === 0 && (
            <p>All of today&apos;s tasks done — shabaash! Tomorrow&apos;s tasks will appear here.</p>
          )}
        </article>
      )}
    </section>
  );
}
