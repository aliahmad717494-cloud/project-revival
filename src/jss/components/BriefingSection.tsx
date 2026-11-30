// @ts-nocheck
/**
 * Daily briefing section — client panel (MASTER FINAL BUILD, Stream 3).
 *
 * Spec: docs/NEXT-LEVEL-FEATURES-BACKLOG.md §E3 / §F5 (redesigned).
 *
 * The client sets their own briefing time (05:00–09:59) and toggles
 * THEIR OWN features — no admin permission needed. Features the admin
 * added are shown with a "Locked by admin" badge and a DISABLED
 * toggle: the client can see them but cannot turn them off (§E3 lock
 * rule). A feature the admin left adjustable (locked=false) shows as
 * the client's own choice.
 *
 * Talks to the REAL briefing routes (GET /api/v1/briefing, PUT
 * /api/v1/briefing/settings). Mutations send the session cookie
 * (`credentials: 'same-origin'`) and the `X-CSRF-Token` header when a
 * `csrfToken` prop is supplied (App passes the user-session token
 * once Stream 2's login lands). A failed save shows the server's
 * message — including `feature_locked` — never a silent success.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl, getBackendUnavailableMessage } from '../modules/config';
import {
  BRIEFING_NEWS_TOPICS,
  getBriefingNewsTopic,
  setBriefingNewsTopic,
  type BriefingNewsTopic,
} from '../modules/briefing/daily-briefing';

export interface BriefingFeatureView {
  enabled: boolean;
  locked: boolean;
  source: 'admin' | 'client';
}

export interface BriefingView {
  time: string;
  features: Record<string, BriefingFeatureView>;
}

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** User-session CSRF token for mutations (App supplies it). */
  csrfToken?: string;
  /** Test seam (Phase 3): render the shell without firing the initial
   * load — the Phase 2 mounts test renders this component with no
   * backend, and the prop never existed on the component, so the
   * test only passed because `tsc -b` was up-to-date and skipped
   * re-checking it. Defaults to false (normal load). */
  skipInitialLoad?: boolean;
  /** P2 (25 Nov 2026) — identity of the signed-in user (App passes
   * `user.email`), or null while signed out. When supplied, the
   * section only loads while signed in, and a 401 failure is retried
   * exactly once when the identity changes (fresh sign-in) — the
   * attempt-identity pattern from the Free-plan gate fix. When
   * omitted (undefined) the legacy mount-load is kept, so existing
   * tests and standalone renders are unaffected. */
  authIdentity?: string | null;
}

const FEATURE_LABELS: Record<string, string> = {
  weather: 'Weather (next 24 hours)',
  dollar: 'Dollar rate (USD → PKR)',
  petrol: 'Petrol & diesel prices',
  prayer: 'Prayer times',
  news: 'News headlines',
};

function featureLabel(name: string): string {
  return FEATURE_LABELS[name] ?? name.replace(/_/g, ' ');
}

export default function BriefingSection({ fetchFn, baseUrl = getApiBaseUrl(), csrfToken, skipInitialLoad = false, authIdentity }: Props) {
  const fetchImpl = fetchFn ?? fetch;
  const [view, setView] = useState<BriefingView | null>(null);
  const [time, setTime] = useState('07:00');
  const [toggles, setToggles] = useState<Record<string, boolean>>({});
  // §AM Stream 9: news topic for the briefing's headlines (BBC News
  // feed — the six topics the server already serves at /api/v1/news).
  // Stored on this device; also sent with the PUT below so the server
  // follow-up that wires BBC news into compose can use it.
  const [newsTopic, setNewsTopicState] = useState<BriefingNewsTopic>(() => getBriefingNewsTopic());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  // P2 (25 Nov 2026) — attempt identity: the identity the last load
  // attempt ran for, and whether any attempt has run. Before this
  // fix the section fired GET /briefing on mount while signed out
  // (App renders it unconditionally), got 401 "Sign in to see your
  // briefing settings.", and never retried — so the error sat there
  // after sign-in until the user clicked Try again.
  const attemptedIdentityRef = useRef<string | null | undefined>(undefined);
  const hasAttemptedRef = useRef(false);
  // Generation counter: a sign-out (or a newer load) invalidates an
  // in-flight load so its late setState cannot overwrite the
  // signed-out state or a newer view.
  const loadSeqRef = useRef(0);

  const load = useCallback(async (identity: string | null | undefined) => {
    const seq = ++loadSeqRef.current;
    attemptedIdentityRef.current = identity;
    hasAttemptedRef.current = true;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchImpl(`${baseUrl}/briefing`, { credentials: 'same-origin' });
      if (seq !== loadSeqRef.current) return; // superseded — abandon
      if (!res.ok) {
        let message = 'Could not load your briefing settings.';
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body?.error?.message) message = body.error.message;
        } catch { /* keep the default */ }
        if (seq !== loadSeqRef.current) return;
        setLoadError(message);
        return;
      }
      const data = (await res.json()) as BriefingView;
      if (seq !== loadSeqRef.current) return;
      setView(data);
      setTime(data.time);
      setToggles(Object.fromEntries(Object.entries(data.features).map(([name, f]) => [name, f.enabled])));
    } catch {
      if (seq !== loadSeqRef.current) return;
      setLoadError(getBackendUnavailableMessage(baseUrl));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [fetchImpl, baseUrl]);

  useEffect(() => {
    if (skipInitialLoad) return;
    if (authIdentity === null) {
      // Signed out: never fetch (a request now can only 401); clear
      // the previous user's view, reset the attempt so the next
      // sign-in — even the same user — loads fresh, and show the
      // honest sign-in state.
      loadSeqRef.current += 1;
      attemptedIdentityRef.current = undefined;
      hasAttemptedRef.current = false;
      setView(null);
      setLoading(false);
      setLoadError('Sign in to see your briefing settings.');
      return;
    }
    // Signed in (string identity) or legacy (undefined): load once
    // per identity. A 401 failure is retried exactly once, and only
    // when the identity changes (fresh sign-in) — never in a loop,
    // never with repeated requests for the same identity.
    if (!hasAttemptedRef.current || attemptedIdentityRef.current !== authIdentity) void load(authIdentity);
  }, [authIdentity, load, skipInitialLoad]);

  async function save(): Promise<void> {
    setSaving(true);
    setSaveError(null);
    setSavedAt(null);
    try {
      // The news feature carries its topic as an object; the server
      // keeps `enabled` today (and the follow-up preserves `topic`
      // the same way it already preserves weather `thresholds`).
      const features: Record<string, boolean | { enabled: boolean; topic: string }> = { ...toggles };
      if (view && 'news' in view.features) {
        features.news = { enabled: toggles.news ?? view.features.news.enabled, topic: newsTopic };
      }
      const res = await fetchImpl(`${baseUrl}/briefing/settings`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        },
        body: JSON.stringify({ time, features }),
      });
      const data = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string }; time?: string; features?: Record<string, BriefingFeatureView> } | null;
      if (!res.ok) {
        setSaveError(data?.error?.message ?? 'Could not save your briefing settings.');
        return;
      }
      if (data && data.time && data.features) {
        setView(data as BriefingView);
        setTime(data.time);
        setToggles(Object.fromEntries(Object.entries(data.features).map(([name, f]) => [name, f.enabled])));
      }
      setSavedAt(new Date().toLocaleTimeString());
    } catch {
      setSaveError(getBackendUnavailableMessage(baseUrl));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <section aria-label="Daily briefing"><p>Loading your briefing settings…</p></section>;
  if (loadError || !view) {
    return (
      <section aria-label="Daily briefing">
        <h2>Daily briefing</h2>
        <p role="alert">{loadError ?? 'Could not load your briefing settings.'}</p>
        {/* P2: no Try again while signed out — a retry then can only
            401 again; signing in loads automatically instead. */}
        {authIdentity !== null && <button type="button" onClick={() => void load(authIdentity)}>Try again</button>}
      </section>
    );
  }

  const names = Object.keys(view.features).sort();
  return (
    <section aria-label="Daily briefing">
      <h2>Daily briefing</h2>
      <p>Android: a notification fires at that time even when the app is closed. Web: spoken when you next open the app after that time. Weather and prayer times use your home city from Your preferences.</p>
      <label htmlFor="briefing-time">
        Briefing time (5 AM – 9 AM)
        <input
          id="briefing-time"
          data-testid="briefing-time"
          type="time"
          min="05:00"
          max="09:59"
          step={60}
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />
      </label>
      <ul>
        {names.map((name) => {
          const feature = view.features[name]!;
          return (
            <li key={name}>
              <label>
                <input
                  type="checkbox"
                  data-testid={`briefing-toggle-${name}`}
                  checked={toggles[name] ?? feature.enabled}
                  disabled={feature.locked}
                  onChange={(e) => setToggles((prev) => ({ ...prev, [name]: e.target.checked }))}
                />
                {featureLabel(name)}
              </label>
              {feature.locked ? (
                <span data-testid={`briefing-locked-${name}`} title="Added by the admin — only the admin can remove it.">Locked by admin</span>
              ) : (
                <span data-testid={`briefing-adjustable-${name}`}>Your choice</span>
              )}
              {name === 'news' ? (
                <span>
                  <label htmlFor="briefing-news-topic">
                    News topic
                    <select
                      id="briefing-news-topic"
                      data-testid="briefing-news-topic"
                      value={newsTopic}
                      disabled={!(toggles.news ?? feature.enabled)}
                      onChange={(e) => {
                        const next = e.target.value as BriefingNewsTopic;
                        setNewsTopicState(next);
                        setBriefingNewsTopic(next);
                      }}
                    >
                      {BRIEFING_NEWS_TOPICS.map((t) => (
                        <option key={t.id} value={t.id}>{t.label}</option>
                      ))}
                    </select>
                  </label>
                  <span> Headlines: BBC News.</span>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      <button type="button" data-testid="briefing-save" onClick={() => void save()} disabled={saving}>
        {saving ? 'Saving…' : 'Save briefing settings'}
      </button>
      {savedAt ? <p role="status">Saved at {savedAt}.</p> : null}
      {saveError ? <p role="alert">{saveError}</p> : null}
    </section>
  );
}
