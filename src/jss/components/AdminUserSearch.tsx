// @ts-nocheck
/**
 * Admin user search (MASTER FINAL BUILD, Stream 2, 17 Nov 2026;
 * backlog §F4, §E9).
 *
 * DEPRECATED as a panel mount (Stage B1, 25 Nov 2026): AdminPanel no
 * longer mounts this section — canonical client search is the Control
 * Center's ClientManagementSection (name/email/user ID + plan/date/
 * status filters + per-client profile/activity). This file is KEPT
 * (still unit-tested; the GET /api/v1/admin/users routes stay live)
 * so Stage C can decide delete vs reuse for its one uncovered view
 * (raw user settings + recent questions). Do not re-mount it without
 * reversing the B1 decision in
 * ~/workspace/verify-logs/next-phase/architecture/ARCHITECTURE-NOTE.md
 * (workspace-root path — the note lives outside this project tree).
 *
 * Search any user by email OR by name (e.g. type "Ahmed" → all
 * Ahmeds appear) and see that user's full data: profile, settings,
 * usage counts and recent questions — from GET /api/v1/admin/users
 * and GET /api/v1/admin/users/:id (Admin-gated + CSRF).
 *
 * Locked (no session) shows the sign-in pointer and no user data.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
}

interface UserListItem {
  id: string;
  email: string;
  name: string | null;
  role: 'admin' | 'user';
  createdAt: number | null;
  lastSeenAt: number | null;
}

interface UserSettings {
  language: string;
  theme: string;
  font_size: string;
  voice_speed: number;
  voice_pitch: number;
  health_tips: boolean;
  offscreen_wake: boolean;
  silent_mode: boolean;
}

interface UserDetail {
  user: UserListItem;
  settings: UserSettings;
  usage: {
    total: number;
    questions: number;
    commands: number;
    searches: number;
    byLayer: Record<string, number>;
  };
  recentQuestions: { text: string; answerLayer: string | null; at: number }[];
}

function fmtDate(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString();
}

export default function AdminUserSearch({ fetchFn, baseUrl }: Props) {
  const fetchImpl: typeof fetch = fetchFn ?? fetch;
  const base = (baseUrl ?? getApiBaseUrl()).replace(/\/$/, '');
  const [auth, setAuth] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [csrfToken, setCsrfToken] = useState<string>('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<UserDetail | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const checkSession = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetchImpl(`${base}/admin/session`, { credentials: 'include' });
      if (!res.ok) {
        setAuth('locked');
        return null;
      }
      const session = (await res.json()) as { csrfToken?: string };
      setAuth('unlocked');
      setCsrfToken(session.csrfToken ?? '');
      return session.csrfToken ?? '';
    } catch {
      setAuth('locked');
      return null;
    }
  }, [base, fetchImpl]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const search = useCallback(async (q: string) => {
    setNotice(null);
    setSelected(null);
    setSearching(true);
    try {
      const token = csrfToken || (await checkSession());
      if (!token) return;
      const res = await fetchImpl(`${base}/admin/users?q=${encodeURIComponent(q)}`, {
        credentials: 'include',
        headers: { 'X-CSRF-Token': token },
      });
      if (res.status === 401 || res.status === 403) {
        setAuth('locked');
        setNotice('Your session expired — sign in again on the sign-in page.');
        return;
      }
      if (!res.ok) throw new Error(`User search answered ${res.status}`);
      const data = (await res.json()) as { users: UserListItem[]; total: number };
      setResults(data.users ?? []);
      setTotal(data.total ?? 0);
    } catch {
      setNotice('Chat backend unavailable — the backend could not be reached. Please try again later.');
    } finally {
      setSearching(false);
    }
  }, [base, checkSession, csrfToken, fetchImpl]);

  const loadDetail = useCallback(async (id: string) => {
    setNotice(null);
    try {
      const token = csrfToken || (await checkSession());
      if (!token) return;
      const res = await fetchImpl(`${base}/admin/users/${encodeURIComponent(id)}`, {
        credentials: 'include',
        headers: { 'X-CSRF-Token': token },
      });
      if (res.status === 401 || res.status === 403) {
        setAuth('locked');
        setNotice('Your session expired — sign in again on the sign-in page.');
        return;
      }
      if (res.status === 404) {
        setNotice('User not found.');
        return;
      }
      if (!res.ok) throw new Error(`User detail answered ${res.status}`);
      setSelected((await res.json()) as UserDetail);
    } catch {
      setNotice('Chat backend unavailable — the backend could not be reached. Please try again later.');
    }
  }, [base, checkSession, csrfToken, fetchImpl]);

  if (auth === 'checking') {
    return (
      <section className="admin-section" aria-label="Admin user search">
        <h2>User Search</h2>
        <p>Checking admin session…</p>
      </section>
    );
  }

  if (auth === 'locked') {
    return (
      <section className="admin-section" aria-label="Admin user search">
        <h2>User Search</h2>
        <p>Sign in with the admin account on the sign-in page to search users.</p>
      </section>
    );
  }

  return (
    <section className="admin-section" aria-label="Admin user search">
      <h2>User Search</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search(query);
        }}
      >
        <label>
          Search by email or name
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Ahmed"
            aria-label="Search users by email or name"
          />
        </label>
        <button type="submit" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
      </form>
      {notice && <p role="alert">{notice}</p>}
      {results.length > 0 && (
        <>
          <p>{total} user{total === 1 ? '' : 's'} found.</p>
          <ul>
            {results.map((u) => (
              <li key={u.id}>
                <button type="button" onClick={() => void loadDetail(u.id)}>
                  {u.name ? `${u.name} — ${u.email}` : u.email}
                </button>
                {' '}({u.role}, last seen {fmtDate(u.lastSeenAt)})
              </li>
            ))}
          </ul>
        </>
      )}
      {results.length === 0 && total === 0 && query.trim().length > 0 && !searching && !notice && (
        <p>No users match “{query}”.</p>
      )}
      {selected && (
        <article aria-label="User detail">
          <h3>{selected.user.name ?? selected.user.email}</h3>
          <p>Email: {selected.user.email}</p>
          <p>Role: {selected.user.role}</p>
          <p>Signed up: {fmtDate(selected.user.createdAt)}</p>
          <p>Last seen: {fmtDate(selected.user.lastSeenAt)}</p>
          <h4>Settings</h4>
          <p>
            Language: {selected.settings.language} · Theme: {selected.settings.theme} ·
            Font: {selected.settings.font_size} · Voice speed: {selected.settings.voice_speed} ·
            Voice pitch: {selected.settings.voice_pitch}
          </p>
          <p>
            Health tips: {selected.settings.health_tips ? 'on' : 'off'} ·
            Off-screen wake-up: {selected.settings.offscreen_wake ? 'on' : 'off'} ·
            Silent mode: {selected.settings.silent_mode ? 'on' : 'off'}
          </p>
          <h4>Usage</h4>
          <p>
            {selected.usage.total} events — {selected.usage.questions} questions,{' '}
            {selected.usage.commands} commands, {selected.usage.searches} searches
          </p>
          {Object.keys(selected.usage.byLayer).length > 0 && (
            <ul>
              {Object.entries(selected.usage.byLayer).map(([layer, count]) => (
                <li key={layer}>{layer} — {count}</li>
              ))}
            </ul>
          )}
          <h4>Recent questions</h4>
          {selected.recentQuestions.length === 0 ? (
            <p>No questions recorded yet.</p>
          ) : (
            <ol>
              {selected.recentQuestions.map((q, i) => (
                <li key={`${q.at}-${i}`}>{q.text}{q.answerLayer ? ` (${q.answerLayer})` : ''}</li>
              ))}
            </ol>
          )}
        </article>
      )}
    </section>
  );
}
