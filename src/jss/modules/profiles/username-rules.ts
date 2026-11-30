// @ts-nocheck
/**
 * Username + public-profile rules — CLIENT copy (Stage B4, 25 Nov 2026).
 *
 * Input validation only. The server (`server/lib/username.js`) is the
 * enforcement point and this file MUST stay identical to it: same
 * constants, same reserved list, same verdicts. The agreement is
 * asserted by tests/username-rules.test.ts — if you change a rule here,
 * change it in both files and update the test. Never authorise a claim
 * from the client; the server re-validates and owns uniqueness.
 */
export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const USERNAME_CHANGE_COOLDOWN_DAYS = 30;
export const USERNAME_HOLD_DAYS = 90;

export const RESERVED_USERNAMES: readonly string[] = Object.freeze([
  '494motors',
  'admin', 'administrator', 'root', 'support', 'help', 'system',
  'moderator', 'mod', 'staff', 'owner', 'superadmin', 'super-admin',
  'official', 'team', 'jss', 'jsservices', 'js-services', 'js_service',
  'ali', 'assistant', 'voice', 'agent', 'bot',
  'user', 'users', 'client', 'clients', 'account', 'accounts',
  'login', 'signin', 'sign-in', 'signup', 'sign-up', 'register',
  'settings', 'dashboard', 'profile', 'profiles', 'search',
  'feedback', 'billing', 'payment', 'payments', 'security', 'privacy',
  'terms', 'about', 'contact', 'home', 'app', 'android', 'ios', 'web',
  'www', 'mail', 'email', 'api', 'service', 'services', 'null',
  'undefined', 'anonymous', 'guest', 'test', 'demo', 'example',
]);

export const CLIENT_UID_SHAPE_RE = /^js-\d+$/i;
export const USERNAME_CHARSET_RE = /^[a-z0-9._-]+$/;

export function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

export type UsernameValidation =
  | { ok: true; username: string }
  | { ok: false; code: string; message: string };

export function validateUsername(raw: unknown): UsernameValidation {
  const username = normalizeUsername(raw);
  if (!username) return { ok: false, code: 'empty', message: 'Choose a username.' };
  if (username.length < USERNAME_MIN_LENGTH) {
    return { ok: false, code: 'too_short', message: `Usernames are at least ${USERNAME_MIN_LENGTH} characters.` };
  }
  if (username.length > USERNAME_MAX_LENGTH) {
    return { ok: false, code: 'too_long', message: `Usernames are at most ${USERNAME_MAX_LENGTH} characters.` };
  }
  if (!USERNAME_CHARSET_RE.test(username)) {
    return { ok: false, code: 'bad_chars', message: 'Use only lowercase letters, numbers, dots, underscores and hyphens.' };
  }
  if (/^[._-]/.test(username) || /[._-]$/.test(username)) {
    return { ok: false, code: 'bad_edges', message: 'A username must start and end with a letter or number.' };
  }
  if (username.includes('..')) {
    return { ok: false, code: 'consecutive_dots', message: 'A username cannot contain two dots in a row.' };
  }
  if (/^\d+$/.test(username)) {
    return { ok: false, code: 'all_digits', message: 'A username cannot be only numbers.' };
  }
  if (CLIENT_UID_SHAPE_RE.test(username)) {
    return { ok: false, code: 'client_uid_shape', message: 'That name is reserved as an internal client ID.' };
  }
  if ((RESERVED_USERNAMES as readonly string[]).includes(username)) {
    return { ok: false, code: 'reserved', message: 'That username is reserved.' };
  }
  return { ok: true, username };
}

export function isReservedUsername(raw: unknown): boolean {
  return (RESERVED_USERNAMES as readonly string[]).includes(normalizeUsername(raw));
}

export type DisplayNameValidation =
  | { ok: true; displayName: string }
  | { ok: false; code: string; message: string };

export function validateDisplayName(raw: unknown): DisplayNameValidation {
  if (typeof raw !== 'string') return { ok: false, code: 'empty', message: 'Choose a display name.' };
  const displayName = raw.trim().replace(/\s+/g, ' ');
  if (!displayName) return { ok: false, code: 'empty', message: 'Choose a display name.' };
  if (displayName.length > 50) {
    return { ok: false, code: 'too_long', message: 'Display names are at most 50 characters.' };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(displayName)) {
    return { ok: false, code: 'bad_chars', message: 'A display name cannot contain control characters.' };
  }
  return { ok: true, displayName };
}

/** The public-search allow-list: the ONLY fields a public search may return. */
export const PUBLIC_PROFILE_FIELDS: readonly string[] = Object.freeze([
  'username', 'display_name', 'photo_url', 'created_at', 'status',
]);
