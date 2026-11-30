// @ts-nocheck
/**
 * Login page — LOGIN ONLY (§AL, Stream 4, 21 Nov 2026).
 *
 * MASTER FINAL BUILD, Stream 2, 17 Nov 2026; backlog §F4;
 * §AH Stream 4, 20 Nov 2026: email-or-mobile sign-in + verification + premium animation.
 *
 * There is NO sign-up here and NO link to one: the APK has a LOGIN
 * page only. A new account is created on the WEBSITE first, then the
 * client signs in here with the SAME email + password they used on
 * the website — website and agent stay connected and the data is
 * saved to that account. Do not mount or link SignupPage from this
 * page (App.tsx mounts LoginPage alone in the §AL rebuild).
 *
 * Signs a client user (or the admin email, once created through the
 * first-run setup flow) in through POST /api/v1/auth/login with an
 * EMAIL or a MOBILE number + password, via UserApi — which resolves
 * its base through getApiBaseUrl() (src/modules/config.ts), i.e. the
 * on-device Backend URL setting, so the APK talks to the same
 * backend the website uses. The session cookie is HttpOnly; the
 * CSRF token is kept in memory only by the UserApi client. On
 * success the session is confirmed with GET /me (best-effort: a
 * failed confirmation still signs in with the login profile, never
 * a fake session) and onSuccess is called with the signed-in user +
 * CSRF token; the parent decides where to go next (App.tsx mounts
 * this page — this component does not navigate). An unverified email
 * fails with 403 `email_not_verified` — the page shows the real
 * message with a resend button instead of a fake success.
 *
 * SUPABASE PATH (Verification + Repair round, Stream S1 — AUTH,
 * 22 Nov 2026; gated by the F-LOGIN-1 readiness check, 27 Nov 2026):
 * sign-in goes through Supabase Auth ONLY when the readiness gate
 * (src/modules/auth/supabase-readiness.ts) has verified the project
 * is actually usable — config present, operator switch on, Auth
 * service healthy, AND the migration-0001 `profiles` table present.
 * Until that probe passes the page renders and submits the NODE
 * form (the safe default on first paint — the gate is async, so a
 * Supabase form is never shown on an unverified guess). 'node'
 * forces the Node path and never probes; 'supabase' still requires
 * the gate to pass — it means "prefer Supabase when verified", not
 * "use Supabase blind". When the gate passes, sign-in is
 * (`supabaseSignIn`, email + password — Supabase sign-in is
 * email-only, no mobile) and the session is the Supabase JWT,
 * persisted by the Supabase client and refreshed automatically.
 * The role then comes from the server-verified auth-bridge profile
 * (best-effort; a failed bridge call keeps the JWT profile, which
 * is always role 'user' — it fails closed for admin). There is no
 * Node session on this path, so onSuccess is called with an empty
 * CSRF token and the forgot-password / resend-verification controls
 * (Node-only) are hidden — password reset on this path goes
 * through Supabase Auth. 'node' forces the Node path even when
 * Supabase is configured.
 * Passwords are never stored or logged here. Presentation is
 * premium-animated (AuthPages.css); the animation never fakes a
 * login state.
 */
import { useEffect, useState } from 'react';
import { UserApi, UserApiError, type UserProfile } from '../modules/ai/settings-api';
import { fetchSupabaseServerProfile, supabaseSignIn } from '../modules/auth/supabase-auth';
import { checkLoginAllowed, recordLoginAttempt, reportSignInError } from '../modules/auth/login-guard';
import { LOGIN_LOCKOUT_MESSAGE, isRateLimitError } from '../modules/auth/login-policy';
import { checkSupabaseAuthReady, getCachedSupabaseAuthReady } from '../modules/auth/supabase-readiness';
import './AuthPages.css';
import './_shared/premium-forms.css';

export type AuthMode = 'auto' | 'supabase' | 'node';

interface Props {
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** 'auto' (default): Supabase when the readiness gate verifies it, otherwise Node. */
  authMode?: AuthMode;
  /** Called on a successful sign-in. */
  onSuccess?: (user: UserProfile, csrfToken: string) => void;
}

export default function LoginPage({ fetchFn, baseUrl, authMode = 'auto', onSuccess }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);

  // F-LOGIN-1 (27 Nov 2026): Supabase is used ONLY once the
  // readiness gate has verified the project (see
  // src/modules/auth/supabase-readiness.ts). The initial state is
  // the cached probe result when one exists, otherwise false — the
  // Node form is the safe first paint; the Supabase form appears
  // only after a probe passes. 'node' never probes at all.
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
    setUnverified(false);
    setBusy(true);
    try {
      if (useSupabase) {
        // Server-side login-attempt protection (24 Nov 2026 ~16:21 PKT):
        // the auth-guard Edge Function holds the failure counter keyed
        // by (account, IP) — a refresh, browser change or cleared
        // storage cannot reset it. A lock is temporary (15 min) and
        // never permanent; unknown emails are COUNTED exactly like known
        // ones, but the remaining count is disclosed only for an
        // existing account (attemptsRemaining is null for unknown
        // emails), so no response reveals whether the account exists.
        // When the guard is unreachable the sign-in proceeds and
        // Supabase's own rate limit is the backstop (fail-open).
        const guard = await checkLoginAllowed(email, fetchFn);
        if (!guard.allowed) {
          setError(guard.message ?? LOGIN_LOCKOUT_MESSAGE);
          return;
        }
        let jwtProfile;
        try {
          jwtProfile = await supabaseSignIn(email, password);
        } catch (signInErr) {
          const message = signInErr instanceof Error ? signInErr.message : 'Sign-in failed.';
          // Only invalid-credentials failures count toward the lockout.
          // reportSignInError returns the guard's post-failure state:
          // attemptsRemaining is a number ONLY when the account exists
          // (null for unknown emails / unreachable guard) — the count
          // is shown only then, never guessed. A 5th failure locks the
          // account and shows Ali's exact fixed lockout message.
          const after = await reportSignInError(email, message, fetchFn);
          if (isRateLimitError(message)) {
            setError('Too many sign-in attempts. Please try again in a few minutes.');
          } else if (after !== null && !after.allowed) {
            setError(after.message ?? LOGIN_LOCKOUT_MESSAGE);
          } else if (after !== null && after.attemptsRemaining !== null) {
            const n = after.attemptsRemaining;
            setError(`${message} You have ${n} sign-in attempt${n === 1 ? '' : 's'} remaining before a 15-minute lock.`);
          } else {
            setError(message);
          }
          return;
        }
        // Success resets the counter server-side (fire-and-forget).
        void recordLoginAttempt(email, true, fetchFn);
        // Role must come from the server-verified session: ask the
        // auth-bridge Edge Function. Best-effort — a failed bridge
        // call keeps the JWT profile (always role 'user'), which
        // fails closed for admin.
        const serverProfile = await fetchSupabaseServerProfile(fetchFn ?? fetch, {
          name: jwtProfile.name,
        });
        onSuccess?.(serverProfile ?? jwtProfile, '');
        return;
      }
      const api = new UserApi({ baseUrl, fetchFn });
      const session = await api.login(email, password);
      // §AL: confirm the session against the same backend (GET /me)
      // so the website↔app link is real, not assumed — the fresh
      // profile is what the parent receives. A failed confirmation
      // never blocks sign-in: the login profile stands.
      let profile: UserProfile = session.user;
      try {
        const me = await api.getMe();
        if (me?.user) profile = me.user;
      } catch {
        // Session confirmation is best-effort (e.g. a same-origin
        // cookie that a cross-origin backend cannot carry yet — see
        // the honest cross-origin limit in src/modules/config.ts).
      }
      onSuccess?.(profile, session.csrfToken ?? '');
    } catch (err) {
      if (err instanceof UserApiError && err.code === 'email_not_verified') {
        setError(err.message);
        setUnverified(true);
      } else if (err instanceof UserApiError) {
        // Node path: the server message already carries the remaining
        // count for an existing account ("… 3 attempts remaining.") and
        // stays generic for unknown emails — shown as-is, never
        // re-counted client-side (the server is the source of truth).
        // err.attemptsRemaining is preserved on the error for callers
        // that need the number (24 Nov 2026 ~16:21 PKT).
        setError(err.message);
      } else if (err instanceof Error) {
        // Supabase path: supabaseSignIn throws a plain Error carrying
        // Supabase's own message (wrong password, unconfirmed email,
        // …) — show it as-is, never the generic backend message.
        setError(err.message);
      } else {
        setError('The service is unavailable right now. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!email.includes('@')) return;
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

  // Phase 4 (22 Nov 2026) — "Forgot password?" requests a reset link
  // for the email typed above. The server answers the same generic
  // message whether the account exists or not; when no mail provider
  // is configured the page says so honestly and points at the admin
  // (whose reset-link endpoint is the only way to get a link until
  // a provider is configured — see docs/EMAIL-PROVIDER-SETUP-2026-11-22.md).
  const requestReset = async () => {
    if (!email.includes('@')) return;
    setForgotBusy(true);
    setError(null);
    setNotice(null);
    try {
      const api = new UserApi({ baseUrl, fetchFn });
      const result = await api.requestPasswordReset(email);
      if (result.mail && result.mail.configured === false) {
        setNotice('No reset email could be sent — no mail provider is configured yet. Ask the admin for a password-reset link.');
      } else {
        setNotice(result.message || 'If an account exists for this email, a password-reset link was requested. Check your inbox — the link expires in 1 hour and can be used once.');
      }
      setForgotOpen(false);
    } catch (err) {
      if (err instanceof UserApiError) {
        setError(err.message);
      } else {
        setError('The service is unavailable right now. Please try again.');
      }
    } finally {
      setForgotBusy(false);
    }
  };

  return (
    <section aria-label="Sign in" className="auth-page pf-auth-card pf-card">
      <h2>Sign in</h2>
      <p>Sign in to Ali AI with your email or mobile number and password.</p>
      {!useSupabase && <p className="auth-notice">New here? Create your account on the website first, then sign in here. There is no sign-up inside the app.</p>}
      {useSupabase && <p className="auth-notice">Sign-in is handled by Supabase (Lovable&rsquo;s built-in auth) — email + password, with the session kept as a secure token.</p>}
      <form onSubmit={submit} className="pf-form">
        <label className="pf-field">
          <span>{useSupabase ? 'Email' : 'Email or mobile number'}</span>
          <input
            className="pf-input"
            type={useSupabase ? 'email' : 'text'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            placeholder={useSupabase ? 'you@example.com' : 'you@example.com or +92 300 1234567'}
            required
          />
        </label>
        <label className="pf-field">
          <span>Password</span>
          <span className="pf-password-row">
          <input
            className="pf-input"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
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
        {error && <p role="alert" className="pf-error">{error}</p>}
        {notice && <p className="auth-notice">{notice}</p>}
        <div className="auth-actions pf-actions">
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {unverified && !useSupabase && (
            <button type="button" className="auth-secondary" onClick={resend} disabled={resendBusy}>
              {resendBusy ? 'Sending…' : 'Resend verification email'}
            </button>
          )}
        </div>
      </form>
      {!useSupabase && (
      <>
      <p>
        <button type="button" className="auth-secondary" onClick={() => setForgotOpen((v) => !v)}>
          Forgot password?
        </button>
      </p>
      {forgotOpen && (
        <div>
          <p className="auth-notice">Enter the email you signed up with — a reset link will be sent to it. The link expires in 1 hour and can be used once.</p>
          {!email.includes('@') && <p className="auth-notice">Type your email address in the sign-in field above first — a reset link can only go to an email, not a mobile number.</p>}
          <button type="button" className="auth-secondary" onClick={requestReset} disabled={forgotBusy || !email.includes('@')}>
            {forgotBusy ? 'Sending…' : 'Send reset link'}
          </button>
        </div>
      )}
      </>
      )}
    </section>
  );
}
