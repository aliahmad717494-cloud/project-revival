// @ts-nocheck
import { defaultFetch, getApiBaseUrl } from '../config';
import { rememberAdminCsrfToken } from '../admin/admin-csrf';
/**
 * User profile + settings API client (MASTER FINAL BUILD, Stream 2,
 * 17 Nov 2026; backlog §F4, §E6).
 *
 * Typed fetch wrappers over the user routes in server/lib/users.js:
 *   POST /api/v1/auth/signup   POST /api/v1/auth/login
 *   POST /api/v1/auth/logout   GET  /api/v1/me
 *   PUT  /api/v1/me/settings
 *
 * No endpoint is invented here: every path, method and field matches
 * a server handler. The session cookie is HttpOnly and is sent by the
 * browser via credentials: 'same-origin'; the CSRF token is kept IN
 * MEMORY ONLY (never localStorage, never a cookie, never a URL) and is
 * sent as X-CSRF-Token on mutations. Passwords are sent only in the
 * body of the signup/login calls (loopback only) and are never stored
 * or logged here.
 */

export type UserRole = 'admin' | 'user';
export type UserLanguage = 'en' | 'ur' | 'pa' | 'hi' | 'ar' | 'it';

export interface UserProfile {
  id: string | null;
  email: string;
  /** Owner name, collected at signup (backlog §E6) — the assistant addresses the owner by this name. */
  name: string | null;
  role: UserRole;
  /** Mobile number for mobile sign-in (§AH Stream 4), or null when unset. */
  mobile?: string | null;
  /** Signup location — ISO country code (e.g. 'PK'), or null when unset (§AI Stream 2). */
  locationCountry?: string | null;
  /** Email confirmation status (§AH Stream 4, migration v33). */
  emailVerified?: boolean;
  /** Mobile-number SMS verification — NOT built (needs a paid SMS provider); always false for now. */
  mobileVerified?: boolean;
  createdAt: number | null;
  lastSeenAt: number | null;
}

/** The signed-in user's own user-profile row (Stage C2 — §3/§4). */
export interface UserProfileDetails {
  username: string | null;
  displayName: string | null;
  bio: string | null;
  visibility: 'private' | 'public';
  photoUrl: string | null;
  coverUrl: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  usernameChangedAt: number | null;
  usernameChangeAvailableAt: number | null;
  /** MASTER UPGRADE (26 Nov 2026) — admin-granted "Verified by JSS"
   *  badge. Absent/false until the server adds it to the payload. */
  verified?: boolean;
}

/** One public profile as returned by GET /api/v1/clients/search — allow-list fields ONLY. */
export interface PublicProfile {
  username: string | null;
  display_name: string | null;
  photo_url: string | null;
  created_at: number | null;
  status: string;
  /** MASTER UPGRADE (26 Nov 2026) — admin-granted "Verified by JSS"
   *  badge (allow-list extension, §3.3). Absent until the server adds it. */
  verified?: boolean;
}

/** One of the signed-in user's own feedback items, with its client-visible status + resolution note (Stage C6). */
export interface MyFeedbackItem {
  id: string | number;
  message: string;
  type?: string | null;
  rating?: number | null;
  status?: string | null;
  featureKey?: string | null;
  createdAt?: string | number | null;
  resolutionNote?: string | null;
  resolutionNoteAt?: number | null;
}

/** Stage C3 (§2) — notification preferences (one row per user; all prayers OFF by default). */
export interface NotificationPreferences {
  fajr: boolean;
  dhuhr: boolean;
  asr: boolean;
  maghrib: boolean;
  isha: boolean;
  method: number | null;
  locationMode: 'city' | 'country' | 'coords';
  city: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  leadMinutes: number;
  jamaatNotify: boolean;
  /** Community (social) inbox preferences — v44/v47 columns, default ON. */
  socialLikes: boolean;
  /** Comments AND replies share one toggle (server maps reply → social_comments). */
  socialComments: boolean;
  socialModeration: boolean;
  socialBadges: boolean;
  socialFollows: boolean;
  updatedAt?: number | null;
}

/** One prayer fire time: the Aladhan azan time and when to notify (azan minus lead). */
export interface PrayerFireEntry {
  prayer: string;
  label: string;
  azanAt: number;
  fireAt: number;
  date: string;
  source: string;
  /** Jamaat sync (patch-applier, 26 Nov 2026): true when this entry fires at the mosque time, not the azan time. */
  jamaat?: boolean;
  /** Mosque name for a jamaat entry. */
  mosque?: string;
  /** Jamaat wall-clock time (HH:MM) for a jamaat entry. */
  jamaatTime?: string;
}

/** GET /api/v1/me/prayer-times response. ok:false means Aladhan could not be reached — no times are guessed. */
export interface PrayerTimesResponse {
  ok: boolean;
  reason?: string;
  message?: string;
  source?: string;
  attribution?: string;
  city?: string | null;
  country?: string | null;
  timezone?: string;
  date?: string | null;
  timings?: { fajr: string; sunrise: string; dhuhr: string; asr: string; maghrib: string; isha: string };
  hijriDate?: string | null;
  methodId?: number | null;
  methodName?: string | null;
  fromCache?: boolean;
  preferences?: NotificationPreferences;
  schedule?: PrayerFireEntry[];
}

/** One server reminder (v42 reminders table). */
export interface ServerReminder {
  id: string;
  title: string;
  body: string | null;
  kind: string;
  fireAt: number;
  repeat: Record<string, unknown>;
  nextFireAt: number | null;
  nativeScheduled: boolean;
  status: string;
  createdAt: number;
  updatedAt: number;
}

/** POST /api/v1/me/prayer-times/sync response. */
export interface PrayerSyncResponse {
  ok: boolean;
  reason?: string;
  message?: string;
  source?: string;
  timezone?: string;
  date?: string | null;
  schedule: PrayerFireEntry[];
  reminders: ServerReminder[];
  /**
   * Jamaat inbox rows generated by this sync (FINAL REMAINING WORK,
   * Worker 2): jamaat times that had already arrived today, recorded
   * in the inbox (queued, not pushed). `{ generated, skipped, rows }`.
   */
  jamaatNotifications?: {
    generated: number;
    skipped: { off: number; noRows: number; notDue: number; duplicate: number };
    rows: { id: string; prayer: string; mosque: string; jamaatTime: string; date: string; fireAt: number }[];
  };
}

export interface UserSettings {
  language: UserLanguage;
  theme: string;
  font_size: string;
  voice_speed: number;
  voice_pitch: number;
  health_tips: boolean;
  offscreen_wake: boolean;
  silent_mode: boolean;
}

export type UserSettingsPatch = Partial<UserSettings>;

export interface UserSession {
  ok: boolean;
  user: UserProfile;
  /** Absent after signup: new accounts are UNVERIFIED and must confirm their email before signing in (§AH Stream 4). */
  csrfToken: string | null;
  /** Admin logins only (D1, 26 Nov 2026): the ADMIN session's CSRF token, minted with the login. Absent for clients. */
  adminCsrfToken?: string;
  /** Signup only: true while the email is still unconfirmed. */
  emailVerified?: boolean;
  verificationRequired?: boolean;
  /** Signup/resend only: honest mail status — with no provider configured, sent is false and code is 'mail_not_configured'. */
  mail?: { configured: boolean; provider?: string | null; sent?: boolean; code?: string; message?: string };
}

export interface MeResponse {
  user: UserProfile;
  settings: UserSettings;
  /**
   * Fresh CSRF token, re-issued on every session restore (the server
   * rotates it on GET /me, mirroring GET /admin/session). The token
   * lives in memory only, so a page reload wipes it — without this,
   * every authenticated mutation (logout, settings, profile) fails
   * with 403 csrf_failed after a reload and the user can never log
   * out. getMe() stores it via setUserCsrfToken.
   */
  csrfToken?: string | null;
}

export class UserApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterMs?: number;
  /**
   * Sign-in attempts left before the 15-minute lock — sent by the
   * server ONLY when the account exists (24 Nov 2026 ~16:21 PKT).
   * Undefined for unknown emails (the server sends no count there),
   * for other errors, and for older servers.
   */
  readonly attemptsRemaining?: number;

  constructor(status: number, code: string, message: string, retryAfterMs?: number, attemptsRemaining?: number) {
    super(message);
    this.name = 'UserApiError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    this.attemptsRemaining = attemptsRemaining;
  }
}

/** In-memory CSRF token for the USER session (separate from the admin one in admin-api.ts). */
let userCsrfToken: string | null = null;

export function setUserCsrfToken(token: string | null): void {
  userCsrfToken = token;
}

export function getUserCsrfToken(): string | null {
  return userCsrfToken;
}

export function clearUserCsrfToken(): void {
  userCsrfToken = null;
}

export interface UserApiOptions {
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
}

/**
 * In-flight GET /me promises, one per API base URL — see getMe().
 * Module-level so concurrent callers from DIFFERENT UserApi instances
 * share the request (the App probe and the LoginPage confirmation use
 * separate instances).
 */
const meInflight = new Map<string, Promise<MeResponse>>();

export class UserApi {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: UserApiOptions = {}) {
    this.baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/$/, '');
    // defaultFetch() binds the global to globalThis: calling the bare
    // native fetch as this.fetchFn(...) throws "Illegal invocation"
    // in browsers (see config.ts).
    this.fetchFn = options.fetchFn ?? defaultFetch();
  }

  /**
   * Single-request core with retry-once-on-403-csrf_failed (final pass,
   * S3, 22 Nov 2026). Multi-tab race: GET /me rotates the CSRF token
   * (server stores only its hash), so if another tab calls getMe(),
   * this tab's in-memory token is dead and its next mutation fails
   * 403 csrf_failed. On exactly that failure — mutation only, status
   * 403, code csrf_failed, first attempt only — refresh via getMe()
   * and retry the SAME request once with the fresh token.
   *
   * Clear/store ordering (deliberate):
   * 1. The STALE token is cleared BEFORE getMe() runs, so a refresh
   *    failure leaves no dead token behind — and so nothing after the
   *    refresh can wipe the fresh token getMe() stores.
   * 2. getMe() is a GET, so it cannot itself enter this retry branch
   *    (no recursion, no loop). If it throws (session gone → 401),
   *    that error propagates: the session is dead and the refresh
   *    error is the honest one.
   * 3. A successful retry returns immediately WITHOUT touching the
   *    token — the fresh token stays live for the next call.
   * 4. If the retry ALSO fails 403 csrf_failed, the fresh token was
   *    rejected by the server too (another rotation happened in
   *    between), so it is genuinely dead and clearing it is correct;
   *    the error is then surfaced, never retried again. The next
   *    call recovers the same way (its own single refresh+retry).
   * A 401 never retries: it means the session itself is gone, and no
   * token refresh can fix it.
   */
  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const method = (init.method ?? 'GET').toUpperCase();
    const isMutation = method !== 'GET' && method !== 'HEAD';
    // At most two attempts: the first try plus ONE retry after a CSRF
    // refresh. A second csrf_failed is surfaced, never looped.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // Headers are rebuilt on every attempt so the retry picks up
      // the refreshed token instead of re-sending the stale one.
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      };
      // Mutations carry the in-memory CSRF token; the session cookie is
      // HttpOnly and is sent by the browser via credentials: 'same-origin'.
      if (isMutation && userCsrfToken) {
        headers['X-CSRF-Token'] = userCsrfToken;
      }
      let res: Response;
      try {
        res = await this.fetchFn(`${this.baseUrl}${path}`, {
          ...init,
          credentials: 'same-origin',
          headers,
        });
      } catch {
        throw new UserApiError(0, 'chat-backend-unavailable', 'Chat backend unavailable — the backend could not be reached. Please try again later.');
      }
      let body: unknown = null;
      try { body = await res.json(); } catch { /* empty / non-JSON body */ }
      if (res.ok) return body as T;
      const err = (body as { error?: { code?: string; message?: string; retryAfterMs?: number; attemptsRemaining?: number } } | null)?.error;
      // Lovable-only divergence (kept — Main reads nested only): the
      // Lovable login-security suite proves the client also honours a
      // top-level attemptsRemaining (older/alternate server shape).
      const top = (body as { attemptsRemaining?: number | null } | null);
      const attemptsRemaining = top?.attemptsRemaining ?? err?.attemptsRemaining;
      const code = err?.code ?? 'service_unavailable';
      if (isMutation && res.status === 403 && code === 'csrf_failed' && attempt === 0) {
        clearUserCsrfToken();
        await this.getMe();
        continue;
      }
      if (res.status === 401 || res.status === 403) clearUserCsrfToken();
      throw new UserApiError(
        res.status,
        code,
        err?.message ?? `Chat server answered ${res.status}.`,
        err?.retryAfterMs,
        attemptsRemaining,
      );
    }
    // Unreachable: the loop always returns or throws.
    throw new UserApiError(0, 'service_unavailable', 'Chat server answered with an unknown error.');
  }

  /**
   * Sign up. Collects the owner name + email + password + LOCATION
   * (§AI Stream 2, 20 Nov 2026 — Ali's own change to the §AH Stream 4
   * three-field rule). The location is an ISO country code from the
   * fixed list (src/modules/ai/countries.ts); the server requires it
   * and refuses an empty/unknown country with a clear 400. The admin
   * email 494motors@gmail.com is refused server-side (403
   * `admin_email_reserved`) — that account is created only through
   * the first-run setup-code flow. On success the account is
   * UNVERIFIED: no session is issued (no csrfToken) until the email
   * is confirmed via the link, then the user signs in. The `mail`
   * field honestly reports whether a confirmation email was sent
   * (false + mail_not_configured while no mail provider is configured).
   */
  async signup(name: string, email: string, password: string, opts: { referredBy?: string; deviceId?: string; locationCountry?: string } = {}): Promise<UserSession> {
    const body: Record<string, string> = { name, email: email.trim().toLowerCase(), password };
    if (opts.locationCountry) body.location_country = opts.locationCountry;
    // [Round §AF, Stream 2 — referrals] A signup that arrived via a
    // referral link (?ref=JS-0001) carries the referrer's UID; the
    // server records the join (pending — the bonus is credited only
    // after the new client's first counted chat message).
    if (opts.referredBy) body.referred_by = opts.referredBy;
    if (opts.deviceId) body.deviceId = opts.deviceId;
    const session = await this.request<UserSession>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setUserCsrfToken(session.csrfToken ?? null);
    return session;
  }

  /**
   * Sign in with an EMAIL or a MOBILE number + password (§AH Stream
   * 4). The identifier is sent as `login`; the server decides which
   * it is ('@' → email, otherwise mobile). On success stores the
   * CSRF token in memory only. An unverified email fails with 403
   * `email_not_verified` — use resendVerification for a new link.
   */
  async login(identifier: string, password: string): Promise<UserSession> {
    const id = identifier.trim();
    const session = await this.request<UserSession>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login: id.includes('@') ? id.toLowerCase() : id, password }),
    });
    setUserCsrfToken(session.csrfToken ?? null);
    // Patch-applier (26 Nov 2026, D4 handoff 1): unified login also
    // mints the admin session — when the response carries the ADMIN
    // CSRF token, remember it for the Admin Panel (it uses the admin
    // token for mutations; the user token 403s with csrf_failed).
    // Absent on non-admin logins and on older servers: then the panel
    // fetches a fresh token via GET /admin/session as before.
    if (typeof session.adminCsrfToken === 'string' && session.adminCsrfToken.length > 0) {
      rememberAdminCsrfToken(session.adminCsrfToken);
    }
    return session;
  }

  /** Request a new email-confirmation link. Honest 503 mail_not_configured while no mail provider is configured. */
  async resendVerification(email: string): Promise<{ ok: boolean; alreadyVerified?: boolean; message?: string; mail?: { configured: boolean; sent?: boolean } }> {
    return this.request<{ ok: boolean; alreadyVerified?: boolean; message?: string; mail?: { configured: boolean; sent?: boolean } }>('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
  }

  /**
   * Request a password-reset link (Phase 4, 22 Nov 2026). The server
   * answers the same generic 200 whether the email exists or not —
   * the `mail` object reports only the system fact "is any provider
   * configured", never whether an account exists or a send was
   * attempted. While no mail provider is configured the link is
   * available only through the admin reset-link endpoint.
   */
  async requestPasswordReset(email: string): Promise<{ ok: boolean; message?: string; mail?: { configured: boolean; provider: string | null } }> {
    return this.request<{ ok: boolean; message?: string; mail?: { configured: boolean; provider: string | null } }>('/auth/request-password-reset', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
  }

  /** Set (or clear, with null) the profile mobile number for mobile sign-in. Strict international format (+92…). */
  async setMobile(mobile: string | null): Promise<{ ok: boolean; user: UserProfile; note?: string }> {
    return this.request<{ ok: boolean; user: UserProfile; note?: string }>('/me/profile', {
      method: 'PUT',
      body: JSON.stringify({ mobile }),
    });
  }

  /** Change the user's own location (country, ISO code from the fixed list). User-changeable at any time (§AI Stream 2). */
  async setLocation(locationCountry: string | null): Promise<{ ok: boolean; user: UserProfile; note?: string }> {
    return this.request<{ ok: boolean; user: UserProfile; note?: string }>('/me/profile', {
      method: 'PUT',
      body: JSON.stringify({ location_country: locationCountry }),
    });
  }

  /** Own user-profile row (GET /api/v1/me/profile). A 401 means not signed in. */
  async getMyProfile(): Promise<{ ok: boolean; user: UserProfile; profile: UserProfileDetails | null }> {
    return this.request<{ ok: boolean; user: UserProfile; profile: UserProfileDetails | null }>('/me/profile');
  }

  /** Update own profile fields (PUT /api/v1/me/profile): display name, username, bio, visibility. */
  async updateMyProfile(patch: {
    display_name?: string | null; displayName?: string | null; username?: string | null;
    bio?: string | null; visibility?: 'private' | 'public';
  }): Promise<{ ok: boolean; user: UserProfile; profile: UserProfileDetails | null; note?: string }> {
    return this.request<{ ok: boolean; user: UserProfile; profile: UserProfileDetails | null; note?: string }>('/me/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }

  /** Username availability (GET /api/v1/me/profile/username-availability). Never authorises a claim. */
  async checkUsername(username: string): Promise<{ ok: boolean; available: boolean; username?: string; code?: string; message?: string }> {
    return this.request<{ ok: boolean; available: boolean; username?: string; code?: string; message?: string }>(
      `/me/profile/username-availability?username=${encodeURIComponent(username)}`,
    );
  }

  /** Upload a profile photo or cover (POST /api/v1/me/profile/photo). `contentBase64` is the raw base64 of a JPEG/PNG/WebP image (no data: prefix). */
  async uploadProfilePhoto(kind: 'photo' | 'cover', contentBase64: string): Promise<{ ok: boolean; kind: string; mime?: string; sizeBytes?: number; photoUrl?: string | null; coverUrl?: string | null; profile: UserProfileDetails | null; note?: string }> {
    return this.request<{ ok: boolean; kind: string; mime?: string; sizeBytes?: number; photoUrl?: string | null; coverUrl?: string | null; profile: UserProfileDetails | null; note?: string }>('/me/profile/photo', {
      method: 'POST',
      body: JSON.stringify({ kind, contentBase64 }),
    });
  }

  /** Public profile search (GET /api/v1/clients/search). Allow-list fields only, server-enforced. */
  async searchPublicProfiles(params: { q?: string; letter?: string; limit?: number; offset?: number } = {}): Promise<{ total: number; limit: number; offset: number; profiles: PublicProfile[] }> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.letter) qs.set('letter', params.letter);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs}` : '';
    return this.request<{ total: number; limit: number; offset: number; profiles: PublicProfile[] }>(`/clients/search${suffix}`);
  }

  /** Own feedback with client-visible status + resolution note (GET /api/v1/feedback). */
  async listMyFeedback(params: { limit?: number; offset?: number } = {}): Promise<{ total: number; limit: number; offset: number; feedback: MyFeedbackItem[] }> {
    const qs = new URLSearchParams();
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs}` : '';
    return this.request<{ total: number; limit: number; offset: number; feedback: MyFeedbackItem[] }>(`/feedback${suffix}`);
  }

  // ---- Stage C3 (§2) — notification preferences, prayer times, reminders
  /** Own notification preferences (GET /api/v1/me/notification-preferences). Defaults: all prayers OFF, lead 10 min. */
  async getNotificationPreferences(): Promise<{ preferences: NotificationPreferences }> {
    return this.request<{ preferences: NotificationPreferences }>('/me/notification-preferences');
  }

  /** Save own notification preferences (PUT /api/v1/me/notification-preferences). */
  async saveNotificationPreferences(patch: Partial<NotificationPreferences>): Promise<{ preferences: NotificationPreferences }> {
    return this.request<{ preferences: NotificationPreferences }>('/me/notification-preferences', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }

  /** Today's Aladhan prayer times + next fire time per enabled prayer (GET /api/v1/me/prayer-times). */
  async getMyPrayerTimes(params: { city?: string; country?: string; method?: number; date?: string } = {}): Promise<PrayerTimesResponse> {
    const qs = new URLSearchParams();
    if (params.city) qs.set('city', params.city);
    if (params.country) qs.set('country', params.country);
    if (params.method !== undefined) qs.set('method', String(params.method));
    if (params.date) qs.set('date', params.date);
    const suffix = qs.toString() ? `?${qs}` : '';
    return this.request<PrayerTimesResponse>(`/me/prayer-times${suffix}`);
  }

  /** Recompute prayer fire times from Aladhan and replace active prayer reminders (POST /api/v1/me/prayer-times/sync). */
  async syncPrayerReminders(): Promise<PrayerSyncResponse> {
    return this.request<PrayerSyncResponse>('/me/prayer-times/sync', { method: 'POST', body: JSON.stringify({}) });
  }

  /** Own server reminders (GET /api/v1/me/reminders). */
  async listReminders(params: { status?: string; limit?: number; offset?: number } = {}): Promise<{ total: number; limit: number; offset: number; reminders: ServerReminder[] }> {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs}` : '';
    return this.request<{ total: number; limit: number; offset: number; reminders: ServerReminder[] }>(`/me/reminders${suffix}`);
  }

  /** Create a server reminder (POST /api/v1/me/reminders). Past fire times are refused by the server. */
  async createReminder(draft: {
    title: string; body?: string | null; kind: string; fireAt?: number;
    repeat?: Record<string, unknown>;
  }): Promise<{ reminder: ServerReminder }> {
    return this.request<{ reminder: ServerReminder }>('/me/reminders', {
      method: 'POST',
      body: JSON.stringify(draft),
    });
  }

  /** Update one own reminder — status, title/body, or nativeScheduled (PATCH /api/v1/me/reminders/:id). */
  async updateReminder(id: string, patch: {
    status?: 'active' | 'done' | 'cancelled'; title?: string; body?: string | null; nativeScheduled?: boolean;
  }): Promise<{ reminder: ServerReminder }> {
    return this.request<{ reminder: ServerReminder }>(`/me/reminders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  /** Delete one own reminder (DELETE /api/v1/me/reminders/:id). */
  async deleteReminder(id: string): Promise<{ deleted: boolean; id: string }> {
    return this.request<{ deleted: boolean; id: string }>(`/me/reminders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  /** Report a reminder actually fired so repeats advance (POST /api/v1/me/reminders/:id/fired). */
  async markReminderFired(id: string): Promise<{ reminder: ServerReminder }> {
    return this.request<{ reminder: ServerReminder }>(`/me/reminders/${encodeURIComponent(id)}/fired`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  /** Sign out: revokes the server session and clears the in-memory CSRF token. */
  async logout(): Promise<{ ok: boolean }> {
    try {
      return await this.request<{ ok: boolean }>('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } finally {
      clearUserCsrfToken();
    }
  }

  /** Current profile + settings. A 401 means not signed in. Stores the re-issued CSRF token (see MeResponse). */
  async getMe(): Promise<MeResponse> {
    // Concurrent callers (App session probe + LoginPage confirmation,
    // or a double mount) share ONE in-flight request per base URL.
    // Without this, two overlapping /me calls rotate the CSRF token
    // twice and the responses can resolve out of order — the stored
    // token is then stale and the next mutation fails with 403
    // csrf_failed. Sequential calls still rotate + store normally.
    const key = this.baseUrl;
    const existing = meInflight.get(key);
    if (existing) return existing;
    const p = this.request<MeResponse>('/me')
      .then((me) => {
        if (me?.csrfToken) setUserCsrfToken(me.csrfToken);
        return me;
      })
      .finally(() => {
        if (meInflight.get(key) === p) meInflight.delete(key);
      });
    meInflight.set(key, p);
    return p;
  }

  /**
   * Save settings (PUT /api/v1/me/settings). Other streams call this
   * endpoint with exactly these field names: language, theme,
   * font_size, voice_speed, voice_pitch, health_tips, offscreen_wake,
   * silent_mode.
   */
  async updateSettings(patch: UserSettingsPatch): Promise<{ ok: boolean; settings: UserSettings }> {
    return this.request<{ ok: boolean; settings: UserSettings }>('/me/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }
}
