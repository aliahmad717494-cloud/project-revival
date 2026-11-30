// @ts-nocheck
/**
 * Signup page (MASTER FINAL BUILD, Stream 2, 17 Nov 2026; backlog §F4, §E6;
 * §AH Stream 4, 20 Nov 2026: verification + premium animation).
 *
 * Creates a client account through POST /api/v1/auth/signup, collecting
 * the OWNER NAME + email + password + LOCATION (country) — §AI Stream 2,
 * 20 Nov 2026: Ali changed his own "three fields only" rule himself.
 * The country picker has NO default selected: the user must choose a
 * country, and the page refuses to submit without one (the server
 * requires it too). Passwords must be 8–15 characters (Ali's rule,
 * 24 Nov 2026 — supersedes N13 9–15). The admin email 494motors@gmail.com is
 * refused server-side (403 `admin_email_reserved`) — that account is
 * created only through the first-run setup-code flow, and the server
 * error message says so; this page shows it as-is.
 *
 * VERIFICATION: a new account is UNVERIFIED — signup does NOT sign the
 * user in. On success this page shows the real verification state
 * (confirmation email sent, or honestly "no mail provider configured
 * yet") with a resend button, and calls onSuccess only if the server
 * ever returns a session (csrfToken). Passwords are never stored or
 * logged here. Presentation is premium-animated (AuthPages.css);
 * the animation never fakes a login state.
 *
 * SUPABASE PATH (Verification + Repair round, Stream S1 — AUTH,
 * 22 Nov 2026; gated by the F-LOGIN-1 readiness check, 27 Nov 2026):
 * when the gate verifies Supabase (`authMode` 'auto'
 * default, or 'supabase'), signup goes through Supabase Auth
 * (`supabaseSignUp`, name + email + password; the country is stored
 * in the user's metadata). Supabase sends the confirmation email —
 * when confirmation is on, signup returns NO session and this page
 * shows the honest "check your email" state instead of pretending
 * the user is signed in; onSuccess is called only when Supabase
 * returns a session. The shared 8–15 client-side rule
 * (validatePasswordLength) is enforced on this path too (24 Nov 2026
 * ~16:21 PKT) — Supabase's own minimum is 6, so the app-side check is
 * the gate; a Supabase error is still shown as-is. The resend button
 * is Node-only (Supabase re-sends from its own flow).
 * 'node' forces the Node path even when Supabase is configured.
 */
import { useEffect, useState } from 'react';
import { UserApi, UserApiError, type UserProfile } from '../modules/ai/settings-api';
import { COUNTRIES } from '../modules/ai/countries';
import { validatePasswordLength } from '../modules/settings/validation';
import { supabaseSignUp } from '../modules/auth/supabase-auth';
import { checkSupabaseAuthReady, getCachedSupabaseAuthReady } from '../modules/auth/supabase-readiness';
import './AuthPages.css';
import './_shared/premium-forms.css';

export type AuthMode = 'auto' | 'supabase' | 'node';

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** 'auto' (default): Supabase when it is configured, otherwise Node. */
  authMode?: AuthMode;
  /** Called only when the server returns a signed-in session (verified accounts). */
  onSuccess?: (user: UserProfile, csrfToken: string) => void;
}

export default function SignupPage({ fetchFn, baseUrl, authMode = 'auto', onSuccess }: Props) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // §AI Stream 2: location (country). No default selected — the user
  // must choose; an empty value is refused client-side AND server-side.
  const [locationCountry, setLocationCountry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  // [Round §AF, Stream 2 — referrals] A join via a referral link
  // (?ref=JS-0001) is forwarded as referred_by, with a stable
  // per-browser device id (best-effort self-referral signal — see
  // docs/REFERRAL-SYSTEM.md). Both are read once, never re-derived.
  const [refCode] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('ref') ?? '';
    } catch {
      return '';
    }
  });
  const [deviceId] = useState(() => {
    try {
      const existing = window.localStorage.getItem('jss-device-id');
      if (existing) return existing;
      const fresh = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `jss-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem('jss-device-id', fresh);
      return fresh;
    } catch {
      return '';
    }
  });

  // F-LOGIN-1 readiness gate (27 Nov 2026, integration — same pattern
  // as LoginPage): Supabase is used ONLY once the gate has verified
  // the project (config + switch + Auth health + profiles table).
  // Node is the safe first paint; 'node' never probes at all.
  const [supabaseReady, setSupabaseReady] = useState<boolean>(() => getCachedSupabaseAuthReady() ?? false);
  useEffect(() => {
    if (authMode === 'node') return;
    let alive = true;
    void checkSupabaseAuthReady().then((ready) => {
      if (alive) setSupabaseReady(ready);
    });
    return () => {
      alive = false;
    };
  }, [authMode]);

  const useSupabase = authMode !== 'node' && supabaseReady;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    // Password rule (Ali, 24 Nov 2026 ~16:21 PKT): 8–15 characters, on
    // BOTH paths — the shared client-side rule is the gate before either
    // backend is asked (Supabase's own minimum is 6, so without this a
    // 6–7 char password could be created on the Supabase path).
    const passwordError = validatePasswordLength(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (!locationCountry) {
      setError('Please choose your country — location is required at signup.');
      return;
    }
    setBusy(true);
    try {
      if (useSupabase) {
        const result = await supabaseSignUp(name, email, password, { locationCountry });
        if (result.needsEmailConfirmation) {
          // Account created, no session yet: Supabase's confirmation
          // email is on its way. Do NOT call onSuccess — the user is
          // not signed in until they click the link.
          setNotice('Account created. Check your email for the confirmation link from Supabase, then come back and sign in.');
        } else if (result.profile) {
          onSuccess?.(result.profile, '');
        } else {
          setNotice('Account created. Check your email for the confirmation link from Supabase, then come back and sign in.');
        }
        return;
      }
      const api = new UserApi({ baseUrl, fetchFn });
      const session = await api.signup(name, email, password, {
        referredBy: refCode || undefined,
        deviceId: deviceId || undefined,
        locationCountry,
      });
      if (session.csrfToken) {
        onSuccess?.(session.user, session.csrfToken);
        return;
      }
      // Unverified: no session yet — show the REAL verification state.
      setNotice(session.mail?.sent
        ? 'Account created. Please check your email for the confirmation link, then sign in.'
        : 'Account created. No verification email could be sent yet — no mail provider is configured. Ask the admin for your confirmation link, then sign in.');
    } catch (err) {
      if (err instanceof UserApiError) {
        setError(err.message);
      } else if (err instanceof Error) {
        // Supabase path: supabaseSignUp throws a plain Error carrying
        // Supabase's own message — show it as-is.
        setError(err.message);
      } else {
        setError('The service is unavailable right now. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!email.trim()) return;
    setResendBusy(true);
    setError(null);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.resendVerification(email);
      setNotice(result.message || 'Verification link requested — check your inbox.');
    } catch (err) {
      if (err instanceof UserApiError && err.code === 'mail_not_configured') {
        setNotice('No verification email could be sent — no mail provider is configured yet. Ask the admin for your confirmation link.');
      } else if (err instanceof UserApiError) {
        setError(err.message);
      } else {
        setError('The service is unavailable right now. Please try again.');
      }
    } finally {
      setResendBusy(false);
    }
  };

  return (
    <section aria-label="Create account" className="auth-page pf-auth-card pf-card">
      <h2>Create your account</h2>
      <p>Tell us your name — the assistant will address you by it.</p>
      <form onSubmit={submit} className="pf-form">
        <label className="pf-field">
          <span>Your name</span>
          <input
            className="pf-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            required
          />
        </label>
        <label className="pf-field">
          <span>Email</span>
          <input
            className="pf-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label className="pf-field">
          <span>Password (8–15 characters)</span>
          <span className="pf-password-row">
          <input
            className="pf-input"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
          <button
            type="button"
            className="auth-secondary btn small-btn"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
          >
            {showPassword ? 'Hide' : 'Show'}
          </button>
          </span>
        </label>
        <label className="pf-field">
          <span>Your country</span>
          <select
            className="pf-input"
            value={locationCountry}
            onChange={(e) => setLocationCountry(e.target.value)}
            aria-label="Your country"
            required
          >
            <option value="">Choose your country</option>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </select>
        </label>
        {error && <p role="alert" className="pf-error">{error}</p>}
        {notice && <p className="auth-notice">{notice}</p>}
        <div className="auth-actions pf-actions">
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
          {notice && !useSupabase && (
            <button type="button" className="auth-secondary" onClick={resend} disabled={resendBusy}>
              {resendBusy ? 'Sending…' : 'Resend verification email'}
            </button>
          )}
        </div>
      </form>
      {useSupabase ? (
        <p>Sign-up is handled by Supabase — Supabase sends the confirmation email.</p>
      ) : (
        <p>Connect Supabase in Lovable (Integrations → Supabase) for Supabase sign-up — this form uses the self-hosted backend instead.</p>
      )}
    </section>
  );
}
