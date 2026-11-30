// @ts-nocheck
// Browser re-export of the shared login + password policy.
// Single source of truth: supabase/functions/_shared/login-policy.ts
// (dependency-free, so the Deno Edge Functions import the same file).
// Edit THAT file — never copy the numbers here.
export {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_POLICY_MESSAGE,
  validatePassword,
  LOGIN_MAX_FAILURES,
  LOGIN_LOCKOUT_MS,
  LOGIN_LOCKOUT_MESSAGE,
  EMPTY_LOGIN_ATTEMPT_STATE,
  evaluateLoginLock,
  nextStateAfterLoginFailure,
  nextStateAfterLoginSuccess,
  remainingLoginAttempts,
  formatLockoutMessage,
  normalizeLoginEmail,
  isInvalidCredentialsError,
  isRateLimitError,
} from '../../../lib/edge/_shared/login-policy.ts';
export type { LoginAttemptState } from '../../../lib/edge/_shared/login-policy.ts';
