// @ts-nocheck
/**
 * Admin Control Center API adapter — JSS FINAL ADMIN CONTROL CENTER
 * (Stream B, UI, 24 Nov 2026).
 *
 * THE single thin adapter for every Control Center call, in both trees
 * (main + Lovable package). Every component in this round calls the
 * server ONLY through `createControlCenterApi(...)` — if an endpoint
 * changes, the fix is one line here, never a hunt through components.
 *
 * Contract endpoints (given by the round brief; implemented by
 * Stream A in server/lib/admin-control-center-routes.js, migration
 * v40 — verified against that file on 24 Nov 2026):
 *   GET  /api/v1/admin/overview
 *   GET/PUT /api/v1/admin/features, POST /api/v1/admin/features/:key/toggle,
 *   POST /api/v1/admin/features, GET /api/v1/admin/features/:key/versions,
 *   POST /api/v1/admin/features/:key/rollback-config
 *   GET/POST /api/v1/admin/releases, POST /api/v1/admin/releases/:id/publish,
 *   POST /api/v1/admin/releases/:id/rollback, GET/POST /api/v1/admin/releases/:id/artifacts
 *   GET /api/v1/admin/clients (+ search/filter/sort/paginate),
 *   GET /api/v1/admin/clients/:id, POST /api/v1/admin/clients/:id/suspend|reactivate,
 *   GET /api/v1/admin/clients/export
 *   GET /api/v1/admin/analytics/usage, POST /api/v1/usage-events
 *   GET/POST /api/v1/feedback, GET /api/v1/admin/feedback,
 *   PATCH /api/v1/admin/feedback/:id, POST /api/v1/admin/feedback/:id/notes
 *   GET /api/v1/feedback/:id/attachments, POST (multipart `file`)
 *   /api/v1/feedback/:id/attachments,
 *   GET /api/v1/feedback/attachments/:attachmentId/download (D4, 26 Nov 2026)
 *   GET /api/v1/admin/audit-log, POST /api/v1/admin/notifications
 *   GET /api/v1/features/visible
 *
 * SHAPE ADAPTATIONS (contract path = real path; the response SHAPES
 * differ from the brief's sketch — the adapter normalises them, so
 * components only ever see the flat shapes in the types below):
 *   - Overview is NESTED: clients{total,active30d,new30d,admins},
 *     subscriptionDistribution{free,basic,standard,premium},
 *     versions{website, android{versionName,versionCode}},
 *     releases{pending,failed,last}, feedback{open},
 *     securityAlerts{loginLockouts30d,tamperEvents30d},
 *     androidSigning{certMatchesExpected}, systemHealth{db,...},
 *     generatedAt. There is no failed-builds count and no
 *     feature-usage ranking in it — those read as "not reported".
 *   - Features: rows are {key,name,description,kind,enabledGlobal}
 *     plus nested config{version,config} and
 *     visibility{plans,groups,availableFrom,availableUntil}.
 *     Plans are free/basic/standard/premium (server PLAN_IDS).
 *     PUT is BODY-KEYED: PUT /admin/features {key, config?, plans?,
 *     groups?, availableFrom?, availableUntil?, name?, description?}.
 *     Only custom features can be renamed (seeded names are audit
 *     names; the server 400s a rename and the UI shows the error).
 *     Adding a feature needs triggers + a canned reply
 *     (createCustomFeature) — config-driven custom commands only.
 *   - Releases: rows are {id, kind, version, versionCode,
 *     changeSummary, status, failureReason, gate, createdAt, ...}
 *     where kind is 'website'|'android' and gate is
 *     {passed, checks:[{name:'build'|'deploymentTarget'|'tests'|
 *     'signedArtifact', ok, detail}]} — the gate is only stored
 *     after a publish attempt. Statuses: draft/gate_failed/blocked/
 *     published/failed/rolled_back. Publish needs {confirm:true}
 *     plus, for website, a tests attestation {passed, runAt}.
 *     Android publish is refused without a stored signed artifact.
 *     Artifacts are {filename, contentBase64, sha256} in, and
 *     {filename, sha256, sizeBytes, ...} out.
 *   - Clients: rows are publicClientRow {id,email,name,role,plan,
 *     status,locationCountry,emailVerified,createdAt,lastSeenAt,
 *     clientUid,rating}; plans free/basic/standard/premium, status
 *     active/suspended only, sort ∈ created_at/email/name/
 *     last_seen_at with order asc/desc, pagination via limit/offset.
 *     Detail is {client} (+account/usage for UID keys).
 *     Export returns {filename,total,csv}.
 *   - Usage analytics is nested: totals{events,activeUsers,
 *     sessions,returningUsers,newUsers}, dau/wau/mau,
 *     mostUsed/leastUsed[{featureKey,events}], trends[{day,events}],
 *     byPlan[{plan,events,users}], byVersion[{appVersion,platform,
 *     events}], eventsByType, abandonmentRate, errorRate,
 *     adoptionAfterReleases[{releaseId,kind,version,
 *     eventsBefore7d,eventsAfter7d}].
 *   - Feedback rows are {id,userEmail,message,status,type,rating,
 *     featureKey,createdAt,...}; types are feedback/rating/problem/
 *     feature_request/improvement. A featureKey must be a registry
 *     key — an unknown key is retried once without it (message kept).
 *   - Usage events are {featureKey, eventType, platform,
 *     appVersion?}; eventType ∈ view/use/complete/error/abandon.
 *   - Audit entries are {id,at,actor,action,target,before,after,
 *     result} (detail = target/result).
 *   - Notifications are {title, body, audience, plan?, userEmail?}.
 *
 * LEGACY FALLBACKS (kept for a server without migration v40):
 * usage analytics → GET /admin/analytics; feedback submit →
 * POST /me/feedback; feedback 'resolved' → POST /:id/resolve.
 *
 * Honesty rule: a call never throws for an HTTP status. It returns
 * { ok, status, data?, error?, unavailable? }. `unavailable` is true
 * for 404/501 (endpoint not built yet) and for a network failure.
 * Components render that as "not available yet" — never as fake data
 * and never as a fake success. No passwords, tokens, API secrets or
 * private credentials are ever requested or displayed by this module.
 */
import { getApiBaseUrl } from '../config';

export interface ControlCenterResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  /** Human-readable error (server message when present). */
  error?: string;
  /** True when the endpoint is not built yet (404/501) or unreachable. */
  unavailable?: boolean;
}

export interface ControlCenterApiOptions {
  baseUrl?: string;
  csrfToken?: string | null;
  fetchFn?: typeof fetch;
  /**
   * Defect-fix round (26 Nov 2026, D-2) — which session endpoint the
   * refresh-once-and-retry path uses to fetch a fresh CSRF token.
   * 'admin' (default): GET /admin/session — admin surfaces only.
   * 'user': GET /me — the CLIENT session's token (login response /
   * getMe flow, settings-api.ts). A client form must NEVER use the
   * admin session endpoint: it 403s for client sessions, so the retry
   * could never succeed. The token itself is the same stable HMAC
   * token either way (D1); only the endpoint that issues it differs.
   */
  csrfRefresh?: 'admin' | 'user';
}

export interface OverviewData {
  registeredClients?: number;
  activeClients?: number;
  newRegistrations?: number;
  adminCount?: number;
  subscriptionDistribution?: { plan: string; count: number }[];
  featureUsageRanking?: { feature: string; count: number }[];
  mostRequestedFeatures?: { feature: string; count: number }[];
  feedbackOverview?: { total?: number; open?: number; resolved?: number; averageRating?: number | null };
  websiteVersion?: string | null;
  androidVersion?: string | null;
  androidVersionCode?: number | null;
  androidSigningCertMatches?: boolean | null;
  pendingReleases?: number;
  failedBuilds?: number;
  failedDeployments?: number;
  securityAlerts?: number;
  systemHealth?: string | null;
  deploymentTargetConfigured?: boolean;
  timestamp?: string | number | null;
  [key: string]: unknown;
}

export interface ManagedFeature {
  key: string;
  name: string;
  description?: string;
  icon?: string;
  category?: string;
  kind?: string;
  enabled: boolean;
  plans?: string[];
  userGroups?: string[];
  /** Explicit plan mapping from v42 `feature_plans` (empty = all plans). */
  featurePlans?: string[];
  /**
   * D4 (26 Nov 2026) — the two plan sources, when the server reports
   * them (D1): `visibilityPlans` (feature_visibility.plans) and
   * `mappedPlans` (feature_plans). They must agree (AND rule); when
   * `agree` is false the row renders a warning badge (see
   * FeatureManagementCenter). Absent on older servers — the UI
   * treats a missing value as "no warning", never as a disagreement.
   */
  planSources?: { visibilityPlans: string[]; mappedPlans: string[]; agree: boolean };
  /** D4 — server-supplied warning text for a plan disagreement, if any. */
  planWarning?: string | null;
  options?: Record<string, unknown>;
  configVersion?: number;
  usageCount?: number;
  status?: string;
  availableFrom?: string | number | null;
  availableUntil?: string | number | null;
  announcement?: string | null;
}

export interface PageItem {
  id: string;
  slug: string;
  title: string;
  navLabel: string;
  category: string;
  sortOrder: number;
  plans: string[];
  groups: string[];
  isSystem: boolean;
  status: string;
}

/**
 * The three change classes (Stage C1, §1 of the order) — one label
 * set used by every admin surface, so a change is never described
 * as something it is not.
 */
export const FEATURE_CHANGE_CLASSES = {
  remote: {
    id: '1',
    label: 'Class 1 — Instant remote config',
    detail: 'Toggle, visibility, plan/group access or a config version. Effective on the next client fetch — no deploy, no new APK.',
  },
  deploy: {
    id: '2',
    label: 'Class 2 — Needs website/app deployment',
    detail: 'A code change. Draft it as a release; website publish stays blocked until a deployment target is configured (ALI_DEPLOY_TARGET).',
  },
  apk: {
    id: '3',
    label: 'Class 3 — Needs new APK build + user update',
    detail: 'Anything native (wake-word engine, alarms, dialer, Wi-Fi, in-call). Remote config can never change native code already installed.',
  },
} as const;

export interface FeatureVersion {
  version: number;
  changedAt?: string | number | null;
  changedBy?: string | null;
  summary?: string;
}

export interface ReleaseGateCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface ReleaseItem {
  id: string;
  target: 'website' | 'android' | string;
  version: string;
  versionCode?: number | null;
  status: string;
  buildStatus?: string | null;
  verificationStatus?: string | null;
  deploymentStatus?: string | null;
  testsPassed?: boolean | null;
  testsRun?: number | null;
  buildVerified?: boolean | null;
  envValidated?: boolean | null;
  deploymentTargetConfigured?: boolean | null;
  gate?: { passed?: boolean; checks?: ReleaseGateCheck[] } | null;
  failureReason?: string | null;
  releaseNotes?: string | null;
  changeSummary?: string | null;
  createdAt?: string | number | null;
  publishedAt?: string | number | null;
  artifactUrl?: string | null;
  artifactName?: string | null;
  artifactSize?: number | null;
  sha256?: string | null;
  signingStatus?: string | null;
  installedVersion?: string | null;
  latestVersion?: string | null;
}

export interface ClientItem {
  id: string;
  username?: string | null;
  uid?: string;
  name?: string | null;
  email?: string | null;
  plan?: string | null;
  status?: string | null;
  registeredAt?: string | number | null;
  lastSeenAt?: string | number | null;
  usageCount?: number | null;
}

export interface ClientDetail extends ClientItem {
  activity?: { label: string; count: number }[];
  features?: { feature: string; count: number }[];
  usageEvents?: number | null;
  feedbackCount?: number | null;
  notificationCount?: number | null;
  clientUid?: string | null;
}

export interface UsageAnalytics {
  dau?: number | null;
  wau?: number | null;
  mau?: number | null;
  mostUsed?: { feature: string; count: number }[];
  leastUsed?: { feature: string; count: number }[];
  trends?: { date: string; count: number }[];
  adoptionAfterReleases?: { release: string; users: number; before?: number }[];
  averageSessions?: number | null;
  meaningfulInteractions?: number | null;
  abandonmentRate?: number | null;
  errorRate?: number | null;
  byPlan?: { plan: string; count: number }[];
  byAppVersion?: { version: string; count: number }[];
  returningUsers?: number | null;
  newUsers?: number | null;
  // Fallback shape from the existing GET /admin/analytics.
  userCount?: number | null;
  totalEvents?: number | null;
  topQuestions?: { text: string; count: number }[];
  topSearches?: { text: string; count: number }[];
  mostActiveUsers?: { userEmail: string | null; count: number }[];
  serviceUsage?: { byLayer?: { layer: string; count: number }[]; byKind?: { kind: string; count: number }[] };
  [key: string]: unknown;
}

export interface FeedbackItem {
  id: string | number;
  feature?: string | null;
  type?: string | null;
  message: string;
  rating?: number | null;
  status?: string | null;
  userEmail?: string | null;
  createdAt?: string | number | null;
  notes?: { text: string; createdAt?: string | number | null; visibleToClient?: boolean }[];
  repeatCount?: number | null;
  /** Client-visible resolution note (Stage C6) — the latest note the admin marked visible to the submitter. */
  resolutionNote?: string | null;
  resolutionNoteAt?: number | null;
  /** D4 — attachments on this feedback item (loaded on demand). */
  attachments?: FeedbackAttachment[];
}

/**
 * D4 (26 Nov 2026) — one feedback attachment (contract with D1):
 * POST /api/v1/feedback/:id/attachments (multipart field `file`),
 * GET /api/v1/feedback/:id/attachments (metadata),
 * GET /api/v1/feedback/attachments/:attachmentId/download.
 * Client limits (UI-enforced, server re-checks): ≤5 MB, images + PDF
 * only. Until D1's endpoints land the list/upload calls answer
 * 404/501 and the adapter reports `unavailable` — never a fake
 * attachment.
 */
export interface FeedbackAttachment {
  id: string | number;
  filename: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  createdAt?: string | number | null;
}

/** One public profile (Stage C2 §5) — allow-list fields ONLY. */
export interface PublicProfileItem {
  username: string | null;
  display_name: string | null;
  photo_url: string | null;
  created_at: number | null;
  status: string;
}

/** Admin view of one client's user-profile (Stage C2 §3/§4). */
export interface ClientProfileView {
  email: string;
  name?: string | null;
  role?: string | null;
  status?: string | null;
  accountCreatedAt?: number | null;
  clientUid?: string | null;
  profile: {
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
  };
}

export interface AuditLogEntry {
  id?: string | number;
  at?: string | number | null;
  actor?: string | null;
  action?: string;
  detail?: string | null;
  target?: string | null;
  before?: unknown;
  after?: unknown;
  result?: string | null;
}

/**
 * One own notification for the client inbox (Stage B2 — backs
 * GET /api/v1/me/notifications). `delivered` is false for every
 * 'queued' + channel 'none' row: recorded, not delivered — the inbox
 * must label it that way, never "sent".
 */
export interface MyNotification {
  id: string;
  title: string;
  body: string;
  audience?: string | null;
  deliveryStatus?: string | null;
  channel?: string | null;
  delivered?: boolean;
  deliveredAt?: number | null;
  read?: boolean;
  readAt?: number | null;
  fireAt?: number | null;
  createdAt?: number | null;
  /** MASTER UPGRADE (26 Nov 2026, Phase 7) — social event kind
   *  carried by the server when the row is a community event
   *  ('like' | 'comment' | 'reply' | 'moderation' |
   *  'badge_granted' | 'badge_revoked'). Absent for announcements
   *  and reminders. The inbox never invents a kind it was not given. */
  kind?: string | null;
  eventType?: string | null;
}

/**
 * Stage C3 (§2) — one admin announcement batch with honest delivery
 * counts. byDeliveryStatus keys are only ever 'queued' (recorded, not
 * delivered) and 'shown-in-inbox' (the owner reported it rendered);
 * nothing is ever reported 'sent' — there is no push channel.
 */
export interface AnnouncementBatch {
  batchId: string;
  title: string;
  body: string;
  audience?: string | null;
  createdBy?: string | null;
  createdAt?: number | null;
  recipients: number;
  read: number;
  unread: number;
  byDeliveryStatus: Record<string, number>;
  byChannel: Record<string, number>;
}

export interface AnnouncementBatchRecipient {
  id: string;
  userEmail: string;
  deliveryStatus: string;
  channel: string;
  delivered: boolean;
  read: boolean;
  readAt?: number | null;
  createdAt?: number | null;
}

export interface AnnouncementBatchDetail extends AnnouncementBatch {
  recipientsList: AnnouncementBatchRecipient[];
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function firstList(body: unknown, keys: string[]): unknown[] {
  if (!body || typeof body !== 'object') return [];
  const obj = body as Record<string, unknown>;
  for (const k of keys) if (Array.isArray(obj[k])) return obj[k] as unknown[];
  for (const v of Object.values(obj)) if (Array.isArray(v)) return v as unknown[];
  return [];
}

/** The server's real plan ids (PLAN_IDS in admin-control-center.js). */
export const CONTROL_CENTER_PLANS = ['free', 'basic', 'standard', 'premium'] as const;

export function createControlCenterApi(opts: ControlCenterApiOptions = {}) {
  const base = (opts.baseUrl ?? getApiBaseUrl()).replace(/\/$/, '');
  const doFetch: typeof fetch = opts.fetchFn ?? fetch;
  // [Stream C, 25 Nov 2026] The CSRF token held by the Admin Panel goes
  // stale: GET /admin/session ROTATES the token on every call, and the
  // provider section's own session reads rotate it again — so by the
  // time the admin clicks a Control Center action, the prop token is
  // often already dead and the mutation 403s with csrf_failed. Like
  // ChatAdminApi, refresh once from GET /admin/session and retry the
  // request a single time; a second failure is returned as-is.
  // (D1, 26 Nov 2026: tokens are stable HMAC now, so rotation no longer
  // happens — but the refresh-once-and-retry contract stays, because a
  // token can still be absent or stale after a reload. D-2: when
  // csrfRefresh is 'user', the refresh reads GET /me instead — the
  // client-capable endpoint — never /admin/session.)
  let csrf = opts.csrfToken ?? null;
  const csrfRefreshPath = opts.csrfRefresh === 'user' ? '/me' : '/admin/session';

  function headers(method: string): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (csrf) h['X-CSRF-Token'] = csrf;
    void method;
    return h;
  }

  async function refreshCsrf(): Promise<boolean> {
    try {
      const res = await doFetch(`${base}${csrfRefreshPath}`, { credentials: 'same-origin' });
      if (!res.ok) return false;
      const body = (await res.json()) as { csrfToken?: string };
      if (typeof body?.csrfToken !== 'string' || body.csrfToken.length === 0) return false;
      csrf = body.csrfToken;
      return true;
    } catch {
      return false;
    }
  }

  async function call<T>(path: string, init?: RequestInit, retried = false): Promise<ControlCenterResult<T>> {
    const method = (init?.method ?? 'GET').toUpperCase();
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        credentials: 'same-origin',
        headers: headers(method),
        ...init,
      });
    } catch {
      return { ok: false, status: 0, unavailable: true, error: 'Backend unavailable — the backend could not be reached. Please try again later.' };
    }
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok) {
      const errCode = (body as { error?: { code?: string } } | null)?.error?.code;
      if (!retried && res.status === 403 && errCode === 'csrf_failed' && (await refreshCsrf())) {
        return call<T>(path, init, true);
      }
      const msg = (body as { error?: { message?: string } } | null)?.error?.message
        ?? (body as { message?: string } | null)?.message;
      const unavailable = res.status === 404 || res.status === 501;
      return { ok: false, status: res.status, unavailable, error: msg ?? `Server answered ${res.status}.` };
    }
    return { ok: true, status: res.status, data: body as T };
  }

  const get = <T,>(path: string) => call<T>(path);
  const post = <T,>(path: string, payload?: unknown) =>
    call<T>(path, { method: 'POST', body: payload === undefined ? undefined : JSON.stringify(payload) });
  const put = <T,>(path: string, payload?: unknown) =>
    call<T>(path, { method: 'PUT', body: payload === undefined ? undefined : JSON.stringify(payload) });
  const patch = <T,>(path: string, payload?: unknown) =>
    call<T>(path, { method: 'PATCH', body: payload === undefined ? undefined : JSON.stringify(payload) });

  /**
   * D4 — normalise the server's plan-sources report (D1 contract):
   * `planSources: { visibilityPlans, mappedPlans, agree }` plus an
   * optional `planWarning` string. Anything malformed reads as
   * "no report" (undefined) — the UI never warns on a shape it
   * cannot understand.
   */
  function normalisePlanSources(o: Record<string, unknown>): ManagedFeature['planSources'] {
    const raw = o.planSources as Record<string, unknown> | null | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.agree !== 'boolean') return undefined;
    return {
      visibilityPlans: arr(raw.visibilityPlans).map(String),
      mappedPlans: arr(raw.mappedPlans).map(String),
      agree: raw.agree,
    };
  }

  /**
   * Multipart call (FormData body — no JSON Content-Type; the
   * browser sets the boundary). Same honesty + refresh-once-and-
   * retry-on-csrf_failed contract as `call()`.
   */
  async function callMultipart<T>(path: string, form: FormData, retried = false): Promise<ControlCenterResult<T>> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        credentials: 'same-origin',
        method: 'POST',
        headers: csrf ? { 'X-CSRF-Token': csrf } : {},
        body: form,
      });
    } catch {
      return { ok: false, status: 0, unavailable: true, error: 'Backend unavailable — the backend could not be reached. Please try again later.' };
    }
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    if (!res.ok) {
      const errCode = (body as { error?: { code?: string } } | null)?.error?.code;
      if (!retried && res.status === 403 && errCode === 'csrf_failed' && (await refreshCsrf())) {
        return callMultipart<T>(path, form, true);
      }
      const msg = (body as { error?: { message?: string } } | null)?.error?.message
        ?? (body as { message?: string } | null)?.message;
      const unavailable = res.status === 404 || res.status === 501;
      return { ok: false, status: res.status, unavailable, error: msg ?? `Server answered ${res.status}.` };
    }
    return { ok: true, status: res.status, data: body as T };
  }

  /** Normalise the server's nested overview (or a flat test shape) to flat OverviewData. */  function normaliseOverview(body: unknown): OverviewData {
    const o = (body ?? {}) as Record<string, unknown>;
    const clients = (o.clients ?? {}) as Record<string, unknown>;
    const versions = (o.versions ?? {}) as Record<string, unknown>;
    const android = (versions.android ?? {}) as Record<string, unknown>;
    const releases = (o.releases ?? {}) as Record<string, unknown>;
    const feedback = (o.feedback ?? {}) as Record<string, unknown>;
    const alerts = (o.securityAlerts ?? {}) as Record<string, unknown>;
    const health = (o.systemHealth ?? {}) as Record<string, unknown>;
    const signing = (o.androidSigning ?? {}) as Record<string, unknown>;
    const dist = o.subscriptionDistribution as Record<string, number> | undefined;
    const flatFb = (o.feedbackOverview ?? {}) as Record<string, unknown>;
    return {
      registeredClients: num(clients.total) ?? num(o.registeredClients),
      activeClients: num(clients.active30d) ?? num(o.activeClients),
      newRegistrations: num(clients.new30d) ?? num(o.newRegistrations),
      adminCount: num(clients.admins),
      subscriptionDistribution: dist && typeof dist === 'object'
        ? Object.entries(dist).map(([plan, count]) => ({ plan, count }))
        : (arr(o.subscriptionDistribution) as { plan: string; count: number }[]),
      featureUsageRanking: arr(o.featureUsageRanking) as { feature: string; count: number }[],
      mostRequestedFeatures: arr(o.mostRequestedFeatures) as { feature: string; count: number }[],
      feedbackOverview: {
        open: num(feedback.open) ?? num(flatFb.open),
        total: num(flatFb.total),
        resolved: num(flatFb.resolved),
        averageRating: typeof flatFb.averageRating === 'number' ? flatFb.averageRating : null,
      },
      websiteVersion: str(versions.website) ?? str(o.websiteVersion),
      androidVersion: str(android.versionName) ?? str(o.androidVersion),
      androidVersionCode: num(android.versionCode) ?? num(o.androidVersionCode),
      androidSigningCertMatches: typeof signing.certMatchesExpected === 'boolean' ? signing.certMatchesExpected : null,
      pendingReleases: num(releases.pending) ?? num(o.pendingReleases),
      failedDeployments: num(releases.failed) ?? num(o.failedDeployments),
      failedBuilds: num(o.failedBuilds),
      securityAlerts: (num(alerts.loginLockouts30d) ?? 0) + (num(alerts.tamperEvents30d) ?? 0) || num(o.securityAlerts),
      systemHealth: str(health.db) ?? str(o.systemHealth),
      deploymentTargetConfigured: typeof o.deploymentTargetConfigured === 'boolean' ? o.deploymentTargetConfigured : undefined,
      timestamp: (o.generatedAt as string | number | null) ?? (o.timestamp as string | number | null) ?? null,
    };
  }

  /** Extract one gate check (by name) from a release's stored gate. */
  function gateCheck(release: Record<string, unknown>, name: string): ReleaseGateCheck | undefined {
    const gate = release.gate as { checks?: ReleaseGateCheck[] } | null | undefined;
    return gate?.checks?.find((c) => c.name === name);
  }

  function normaliseRelease(x: unknown): ReleaseItem | null {
    const o = x as Record<string, unknown>;
    const id = str(o.id);
    if (!id) return null;
    const target = str(o.kind) ?? str(o.target) ?? 'website';
    const gate = (o.gate ?? null) as { passed?: boolean; checks?: ReleaseGateCheck[] } | null;
    const tests = gateCheck(o, 'tests');
    const build = gateCheck(o, 'build');
    const deployTarget = gateCheck(o, 'deploymentTarget');
    const signed = gateCheck(o, 'signedArtifact');
    return {
      id,
      target,
      version: str(o.version) ?? '—',
      versionCode: num(o.versionCode),
      status: str(o.status) ?? 'unknown',
      buildStatus: str(o.buildStatus),
      verificationStatus: str(o.verificationStatus),
      deploymentStatus: str(o.deploymentStatus),
      testsPassed: tests ? tests.ok : (typeof o.testsPassed === 'boolean' ? o.testsPassed : null),
      testsRun: num(o.testsRun),
      buildVerified: build ? build.ok : (typeof o.buildVerified === 'boolean' ? o.buildVerified : null),
      // The server gate has no env check — env validation is never
      // claimed from a gate; it stays "not reported" unless the
      // server reports it in the flat shape.
      envValidated: typeof o.envValidated === 'boolean' ? o.envValidated : null,
      deploymentTargetConfigured: deployTarget ? deployTarget.ok : (typeof o.deploymentTargetConfigured === 'boolean' ? o.deploymentTargetConfigured : null),
      gate,
      failureReason: str(o.failureReason),
      releaseNotes: str(o.releaseNotes ?? o.notes),
      changeSummary: str(o.changeSummary ?? o.summary),
      createdAt: (o.createdAt as string | number | null) ?? null,
      publishedAt: (o.publishedAt as string | number | null) ?? null,
      artifactUrl: str(o.artifactUrl),
      artifactName: str(o.artifactName ?? o.filename),
      artifactSize: num(o.artifactSize ?? o.sizeBytes),
      sha256: str(o.sha256),
      signingStatus: signed ? (signed.ok ? 'signed' : 'not signed') : str(o.signingStatus),
      installedVersion: str(o.installedVersion),
      latestVersion: str(o.latestVersion),
    };
  }

  /** Normalise the server's nested usage analytics (or a flat test shape). */
  function normaliseUsage(body: unknown): UsageAnalytics {
    const o = (body ?? {}) as Record<string, unknown>;
    const totals = (o.totals ?? {}) as Record<string, unknown>;
    const eventsByType = (o.eventsByType ?? {}) as Record<string, unknown>;
    const mapPairs = (list: unknown[], keyField: string, countField: string) =>
      (Array.isArray(list) ? list : []).map((r) => {
        const row = r as Record<string, unknown>;
        return { feature: str(row[keyField]) ?? '', count: num(row[countField]) ?? 0 };
      }).filter((r) => r.feature);
    const mostUsed = Array.isArray(o.mostUsed) && (o.mostUsed[0] as Record<string, unknown> | undefined)?.featureKey !== undefined
      ? mapPairs(o.mostUsed, 'featureKey', 'events')
      : (o.mostUsed as { feature: string; count: number }[] | undefined);
    const leastUsed = Array.isArray(o.leastUsed) && (o.leastUsed[0] as Record<string, unknown> | undefined)?.featureKey !== undefined
      ? mapPairs(o.leastUsed, 'featureKey', 'events')
      : (o.leastUsed as { feature: string; count: number }[] | undefined);
    const trends = Array.isArray(o.trends) && (o.trends[0] as Record<string, unknown> | undefined)?.day !== undefined
      ? (o.trends as { day: string; events: number }[]).map((t) => ({ date: t.day, count: t.events }))
      : (o.trends as { date: string; count: number }[] | undefined);
    return {
      dau: num(o.dau),
      wau: num(o.wau),
      mau: num(o.mau),
      mostUsed,
      leastUsed,
      trends,
      adoptionAfterReleases: Array.isArray(o.adoptionAfterReleases)
        ? (o.adoptionAfterReleases as Record<string, unknown>[]).map((a) => ({
            release: `${str(a.kind) ?? ''} ${str(a.version) ?? ''}`.trim() || str(a.release) || '—',
            users: num(a.eventsAfter7d) ?? num(a.users) ?? 0,
            before: num(a.eventsBefore7d),
          }))
        : undefined,
      averageSessions: num(totals.sessions) ?? num(o.averageSessions),
      meaningfulInteractions: num(eventsByType.use) ?? num(o.meaningfulInteractions),
      abandonmentRate: typeof o.abandonmentRate === 'number' ? o.abandonmentRate : null,
      errorRate: typeof o.errorRate === 'number' ? o.errorRate : null,
      byPlan: Array.isArray(o.byPlan) && (o.byPlan[0] as Record<string, unknown> | undefined)?.events !== undefined
        ? (o.byPlan as { plan: string; events: number }[]).map((p) => ({ plan: p.plan, count: p.events }))
        : (o.byPlan as { plan: string; count: number }[] | undefined),
      byAppVersion: Array.isArray(o.byVersion)
        ? (o.byVersion as { appVersion: string; events: number }[]).map((v) => ({ version: v.appVersion, count: v.events }))
        : (o.byAppVersion as { version: string; count: number }[] | undefined),
      returningUsers: num(totals.returningUsers) ?? num(o.returningUsers),
      newUsers: num(totals.newUsers) ?? num(o.newUsers),
      userCount: num(o.userCount),
      totalEvents: num(totals.events) ?? num(o.totalEvents),
      topQuestions: o.topQuestions as UsageAnalytics['topQuestions'],
      topSearches: o.topSearches as UsageAnalytics['topSearches'],
      mostActiveUsers: o.mostActiveUsers as UsageAnalytics['mostActiveUsers'],
      serviceUsage: o.serviceUsage as UsageAnalytics['serviceUsage'],
    };
  }

  function normaliseClient(x: unknown): ClientItem | null {
    const o = x as Record<string, unknown>;
    const id = str(o.id);
    if (!id) return null;
    return {
      id,
      username: str(o.username),
      uid: str(o.clientUid ?? o.client_uid ?? o.uid),
      name: str(o.name),
      email: str(o.email),
      plan: str(o.plan),
      status: str(o.status),
      registeredAt: (o.createdAt as string | number | null) ?? (o.registeredAt as string | number | null) ?? null,
      lastSeenAt: (o.lastSeenAt as string | number | null) ?? (o.last_seen_at as string | number | null) ?? null,
      usageCount: num(o.usageCount),
    };
  }

  return {
    /** Raw low-level call — for tests / one-off contract probes only. */
    raw: call,

    getOverview: async (): Promise<ControlCenterResult<OverviewData>> => {
      const r = await get<unknown>('/admin/overview');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return { ok: true, status: r.status, data: normaliseOverview(r.data) };
    },

    listFeatures: async (): Promise<ControlCenterResult<ManagedFeature[]>> => {
      const r = await get<unknown>('/admin/features');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const list = firstList(r.data, ['features', 'items']);
      return {
        ok: true, status: r.status,
        data: list.map((f) => {
          const o = f as Record<string, unknown>;
          const config = (o.config ?? {}) as Record<string, unknown>;
          const cfg = (config.config ?? {}) as Record<string, unknown>;
          const vis = (o.visibility ?? {}) as Record<string, unknown>;
          return {
            key: str(o.key) ?? str(o.id) ?? '',
            name: str(o.name) ?? str(o.key) ?? 'Unnamed feature',
            description: str(o.description),
            icon: str(cfg.icon ?? o.icon),
            category: str(cfg.category ?? o.category) ?? str(o.kind),
            kind: str(o.kind),
            enabled: (o.enabledGlobal ?? o.enabled) === true,
            plans: arr(vis.plans ?? o.plans).map(String),
            userGroups: arr(vis.groups ?? o.userGroups ?? o.groups).map(String),
            featurePlans: arr(o.featurePlans ?? o.feature_plans).map(String),
            planSources: normalisePlanSources(o),
            planWarning: str(o.planWarning),
            options: (Object.keys(cfg).length ? cfg : (o.options as Record<string, unknown>)) ?? undefined,
            configVersion: num(config.version),
            usageCount: num(o.usageCount ?? o.usage),
            status: str(o.status),
            availableFrom: (vis.availableFrom as string | number | null) ?? (o.availableFrom as string | number | null) ?? null,
            availableUntil: (vis.availableUntil as string | number | null) ?? (o.availableUntil as string | number | null) ?? null,
            announcement: str(cfg.announcement ?? o.announcement),
          } satisfies ManagedFeature;
        }).filter((f) => f.key),
      };
    },
    updateFeature: (key: string, patchBody: Partial<ManagedFeature> & { config?: Record<string, unknown> }) => {
      // PUT is body-keyed on the real server. Icon/category/
      // announcement are not server columns — they travel inside
      // the JSON config object (data, never code).
      const config: Record<string, unknown> = { ...(patchBody.config ?? patchBody.options ?? {}) };
      if (patchBody.icon !== undefined) config.icon = patchBody.icon;
      if (patchBody.category !== undefined) config.category = patchBody.category;
      if (patchBody.announcement !== undefined) config.announcement = patchBody.announcement;
      const body: Record<string, unknown> = { key };
      if (Object.keys(config).length) body.config = config;
      if (patchBody.plans !== undefined) body.plans = patchBody.plans;
      if (patchBody.userGroups !== undefined) body.groups = patchBody.userGroups;
      if (patchBody.availableFrom !== undefined) body.availableFrom = patchBody.availableFrom;
      if (patchBody.availableUntil !== undefined) body.availableUntil = patchBody.availableUntil;
      if (patchBody.name !== undefined) body.name = patchBody.name;
      if (patchBody.description !== undefined) body.description = patchBody.description;
      return put<ManagedFeature>('/admin/features', body);
    },
    toggleFeature: async (key: string, enabled: boolean): Promise<ControlCenterResult<ManagedFeature>> => {
      const r = await post<unknown>(`/admin/features/${encodeURIComponent(key)}/toggle`, { enabled });
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      // The server answers { feature, config } (Stage C1: the toggle
      // is versioned); older fixtures answer the flat feature.
      const body = (r.data ?? {}) as Record<string, unknown>;
      const f = (body.feature ?? body) as Record<string, unknown>;
      const cfg = (body.config ?? {}) as Record<string, unknown>;
      return {
        ok: true, status: r.status,
        data: {
          key: str(f.key) ?? key,
          name: str(f.name) ?? key,
          description: str(f.description),
          kind: str(f.kind),
          enabled: (f.enabledGlobal ?? f.enabled) === true,
          configVersion: num(cfg.version),
          planSources: normalisePlanSources(f),
          planWarning: str(f.planWarning),
        },
      };
    },
    addFeature: (feature: Partial<ManagedFeature> & { triggers?: string[]; reply?: string }) =>
      post<ManagedFeature>('/admin/features', {
        key: feature.key, name: feature.name, description: feature.description,
        triggers: feature.triggers, reply: feature.reply,
      }),
    getFeatureVersions: async (key: string): Promise<ControlCenterResult<FeatureVersion[]>> => {
      const r = await get<unknown>(`/admin/features/${encodeURIComponent(key)}/versions`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return { ok: true, status: r.status, data: firstList(r.data, ['versions']).map((v) => {
        const o = v as Record<string, unknown>;
        const cfg = (o.config ?? {}) as Record<string, unknown>;
        const keys = Object.keys(cfg);
        return {
          version: num(o.version) ?? 0,
          changedAt: (o.updatedAt as string | number | null) ?? (o.changedAt as string | number | null) ?? null,
          changedBy: str(o.updatedBy ?? o.changedBy),
          summary: str(o.summary) ?? (keys.length ? `config: ${keys.map((k) => `${k}=${JSON.stringify(cfg[k])}`).join(', ').slice(0, 120)}` : 'config: (empty)'),
        };
      }) };
    },
    rollbackFeatureConfig: (key: string, version: number) =>
      post(`/admin/features/${encodeURIComponent(key)}/rollback-config`, { version }),
    /** Explicit plan mapping (v42 feature_plans): empty = all plans. */
    getFeaturePlans: async (key: string): Promise<ControlCenterResult<string[]>> => {
      const r = await get<unknown>(`/admin/features/${encodeURIComponent(key)}/plans`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const plans = ((r.data as Record<string, unknown> | null)?.plans ?? []) as unknown[];
      return { ok: true, status: r.status, data: plans.map(String) };
    },
    setFeaturePlans: (key: string, plans: string[]) =>
      post<{ key?: string; plans?: string[] }>(`/admin/features/${encodeURIComponent(key)}/plans`, { plans }),
    /** Pages (existing sections only — metadata, never a new coded page). */
    listPages: async (): Promise<ControlCenterResult<PageItem[]>> => {
      const r = await get<unknown>('/admin/pages');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return {
        ok: true, status: r.status,
        data: firstList(r.data, ['pages', 'items']).map((p) => {
          const o = p as Record<string, unknown>;
          return {
            id: str(o.id) ?? '', slug: str(o.slug) ?? '', title: str(o.title) ?? str(o.id) ?? '',
            navLabel: str(o.navLabel) ?? str(o.title) ?? '', category: str(o.category) ?? '',
            sortOrder: num(o.sortOrder) ?? 0,
            plans: arr(o.plans).map(String), groups: arr(o.groups).map(String),
            isSystem: o.isSystem === true, status: str(o.status) ?? 'published',
          } satisfies PageItem;
        }).filter((p) => p.id),
      };
    },
    updatePage: (id: string, patch: Partial<PageItem>) =>
      put<{ page?: PageItem }>(`/admin/pages/${encodeURIComponent(id)}`, patch),
    listVisiblePages: async (): Promise<ControlCenterResult<PageItem[]>> => {
      const r = await get<unknown>('/pages');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const data = (r.data ?? {}) as Record<string, unknown>;
      return {
        ok: true, status: r.status,
        data: firstList(data, ['pages']).map((p) => {
          const o = p as Record<string, unknown>;
          return {
            id: str(o.id) ?? '', slug: str(o.slug) ?? '', title: str(o.title) ?? '',
            navLabel: str(o.navLabel) ?? '', category: str(o.category) ?? '',
            sortOrder: num(o.sortOrder) ?? 0,
            plans: arr(o.plans).map(String), groups: arr(o.groups).map(String),
            isSystem: o.isSystem === true, status: str(o.status) ?? 'published',
          } satisfies PageItem;
        }).filter((p) => p.id),
      };
    },

    listReleases: async (): Promise<ControlCenterResult<ReleaseItem[]>> => {
      const r = await get<unknown>('/admin/releases');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const raw = (r.data as Record<string, unknown> | null) ?? {};
      const list = firstList(r.data, ['releases', 'items']);
      void raw;
      return { ok: true, status: r.status, data: list.map(normaliseRelease).filter((x): x is ReleaseItem => x !== null) };
    },
    createRelease: (release: { target: string; version: string; versionCode?: number | null; releaseNotes?: string; changeSummary?: string }) =>
      post<ReleaseItem>('/admin/releases', { kind: release.target, version: release.version, versionCode: release.versionCode ?? null, changeSummary: release.changeSummary ?? release.releaseNotes ?? '' }),
    publishRelease: (id: string, opts?: { confirm?: boolean; testsAttestation?: { passed: boolean; runAt: number } | null }) =>
      post(`/admin/releases/${encodeURIComponent(id)}/publish`, { confirm: opts?.confirm === true, testsAttestation: opts?.testsAttestation ?? null }),
    rollbackRelease: (id: string) => post(`/admin/releases/${encodeURIComponent(id)}/rollback`, {}),
    getReleaseArtifacts: async (id: string): Promise<ControlCenterResult<ReleaseItem[]>> => {
      const r = await get<unknown>(`/admin/releases/${encodeURIComponent(id)}/artifacts`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return { ok: true, status: r.status, data: firstList(r.data, ['artifacts', 'items']).map((x) => {
        const o = x as Record<string, unknown>;
        return {
          id: str(o.id) ?? '', target: '', version: '—',
          status: str(o.status) ?? '', artifactName: str(o.filename ?? o.artifactName ?? o.name),
          artifactSize: num(o.sizeBytes ?? o.artifactSize ?? o.size), artifactUrl: str(o.artifactUrl ?? o.url),
          signingStatus: str(o.signingStatus), versionCode: num(o.versionCode), sha256: str(o.sha256),
        } satisfies ReleaseItem;
      }) };
    },
    uploadArtifact: (id: string, artifact: { filename: string; contentBase64: string; sha256: string }) =>
      post(`/admin/releases/${encodeURIComponent(id)}/artifacts`, artifact),

    listClients: async (params: { q?: string; plan?: string; status?: string; sort?: string; page?: number; limit?: number } = {}): Promise<ControlCenterResult<{ clients: ClientItem[]; total: number; page: number }>> => {
      // Server sort ∈ created_at/email/name/last_seen_at + order asc/desc.
      const sortMap: Record<string, { sort: string; order: string }> = {
        registered_desc: { sort: 'created_at', order: 'desc' },
        registered_asc: { sort: 'created_at', order: 'asc' },
        name_asc: { sort: 'name', order: 'asc' },
        usage_desc: { sort: 'last_seen_at', order: 'desc' },
      };
      const mapped = sortMap[params.sort ?? ''] ?? { sort: params.sort ?? 'last_seen_at', order: 'desc' };
      const limit = params.limit ?? 10;
      const page = params.page ?? 1;
      const qs = new URLSearchParams();
      if (params.q) qs.set('q', params.q);
      if (params.plan) qs.set('plan', params.plan);
      if (params.status) qs.set('status', params.status);
      qs.set('sort', mapped.sort);
      qs.set('order', mapped.order);
      qs.set('limit', String(limit));
      qs.set('offset', String((page - 1) * limit));
      const r = await get<unknown>(`/admin/clients?${qs}`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const list = firstList(r.data, ['clients', 'items']);
      const total = num((r.data as Record<string, unknown> | null)?.total) ?? list.length;
      return {
        ok: true, status: r.status,
        data: { total, page, clients: list.map(normaliseClient).filter((c): c is ClientItem => c !== null) },
      };
    },
    getClient: async (id: string): Promise<ControlCenterResult<ClientDetail>> => {
      const r = await get<unknown>(`/admin/clients/${encodeURIComponent(id)}`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const body = (r.data ?? {}) as Record<string, unknown>;
      const account = (body.account ?? body.client ?? body) as Record<string, unknown>;
      const base = normaliseClient(account) ?? { id, name: null, email: null, plan: null, status: null, registeredAt: null, lastSeenAt: null };
      const usage = (body.usage ?? account.usage ?? {}) as Record<string, unknown>;
      const feedbackCount = num(body.feedbackCount ?? account.feedbackCount);
      const notificationCount = num((body as Record<string, unknown>).notificationCount ?? account.notificationCount);
      const usageEvents = num(usage.events);
      return {
        ok: true, status: r.status,
        data: {
          ...base,
          clientUid: str(account.clientUid ?? account.client_uid),
          usageEvents: usageEvents ?? num(account.usageCount),
          feedbackCount,
          notificationCount,
          activity: [
            { label: 'Usage events', count: usageEvents ?? 0 },
            { label: 'Feedback submitted', count: feedbackCount ?? 0 },
            { label: 'Notifications sent', count: notificationCount ?? 0 },
          ],
          features: Array.isArray(body.features)
            ? (body.features as { feature: string; count: number }[])
            : undefined,
        },
      };
    },
    suspendClient: (id: string) => post(`/admin/clients/${encodeURIComponent(id)}/suspend`, {}),
    reactivateClient: (id: string) => post(`/admin/clients/${encodeURIComponent(id)}/reactivate`, {}),
    exportClients: () => get<{ filename?: string; total?: number; csv?: string }>('/admin/clients/export'),

    /** Admin view of one client's user-profile (GET /api/v1/admin/clients/:id/profile). */
    getClientProfile: async (id: string): Promise<ControlCenterResult<ClientProfileView>> => {
      const r = await get<unknown>(`/admin/clients/${encodeURIComponent(id)}/profile`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const o = (r.data ?? {}) as Record<string, unknown>;
      const p = (o.profile ?? {}) as Record<string, unknown>;
      return {
        ok: true, status: r.status,
        data: {
          email: str(o.email) ?? id,
          name: str(o.name) ?? null, role: str(o.role) ?? null, status: str(o.status) ?? null,
          accountCreatedAt: num(o.accountCreatedAt) ?? null, clientUid: str(o.clientUid) ?? null,
          profile: {
            username: str(p.username) ?? null, displayName: str(p.displayName) ?? null, bio: str(p.bio) ?? null,
            visibility: (p.visibility === 'public' ? 'public' : 'private') as 'private' | 'public',
            photoUrl: str(p.photoUrl) ?? null, coverUrl: str(p.coverUrl) ?? null,
            createdAt: num(p.createdAt) ?? null, updatedAt: num(p.updatedAt) ?? null,
            usernameChangedAt: num(p.usernameChangedAt) ?? null, usernameChangeAvailableAt: num(p.usernameChangeAvailableAt) ?? null,
          },
        },
      };
    },

    /** Admin change of one client's user-profile (PUT /api/v1/admin/clients/:id/profile). */
    updateClientProfile: (id: string, patch: { displayName?: string | null; username?: string | null; bio?: string | null; visibility?: 'private' | 'public' }) =>
      put(`/admin/clients/${encodeURIComponent(id)}/profile`, patch),

    /** Public profile search (GET /api/v1/clients/search). Allow-list fields only, server-enforced. */
    searchPublicProfiles: async (params: { q?: string; letter?: string; limit?: number; offset?: number } = {}): Promise<ControlCenterResult<{ profiles: PublicProfileItem[]; total: number }>> => {
      const qs = new URLSearchParams();
      if (params.q) qs.set('q', params.q);
      if (params.letter) qs.set('letter', params.letter);
      if (params.limit !== undefined) qs.set('limit', String(params.limit));
      if (params.offset !== undefined) qs.set('offset', String(params.offset));
      const suffix = qs.toString() ? `?${qs}` : '';
      const r = await get<unknown>(`/clients/search${suffix}`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const body = (r.data ?? {}) as Record<string, unknown>;
      return {
        ok: true, status: r.status,
        data: {
          total: num(body.total) ?? 0,
          profiles: firstList(r.data, ['profiles', 'items']).map((x) => {
            const o = x as Record<string, unknown>;
            return {
              username: str(o.username) ?? null,
              display_name: str(o.display_name) ?? null,
              photo_url: str(o.photo_url) ?? null,
              created_at: num(o.created_at) ?? null,
              status: str(o.status) ?? 'active',
            } satisfies PublicProfileItem;
          }),
        },
      };
    },

    /** The signed-in client's own feedback, with status + resolution note (GET /api/v1/feedback). */
    listMyFeedback: async (): Promise<ControlCenterResult<FeedbackItem[]>> => {
      const r = await get<unknown>('/feedback');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return {
        ok: true, status: r.status,
        data: firstList(r.data, ['feedback', 'items']).map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: (o.id as string | number) ?? '',
            feature: str(o.featureKey ?? o.feature), type: str(o.type),
            message: str(o.message) ?? '',
            rating: num(o.rating),
            status: str(o.status) ?? 'new',
            userEmail: str(o.userEmail ?? o.email),
            createdAt: (o.createdAt as string | number | null) ?? null,
            resolutionNote: str(o.resolutionNote) ?? null,
            resolutionNoteAt: num(o.resolutionNoteAt) ?? null,
          } satisfies FeedbackItem;
        }),
      };
    },

    /** One feedback item + notes (admin, GET /api/v1/admin/feedback/:id). */
    getFeedback: async (id: string | number): Promise<ControlCenterResult<FeedbackItem>> => {
      const r = await get<unknown>(`/admin/feedback/${encodeURIComponent(String(id))}`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const o = (((r.data ?? {}) as Record<string, unknown>).feedback ?? r.data ?? {}) as Record<string, unknown>;
      return {
        ok: true, status: r.status,
        data: {
          id: (o.id as string | number) ?? id,
          feature: str(o.featureKey ?? o.feature), type: str(o.type),
          message: str(o.message) ?? '',
          rating: num(o.rating),
          status: str(o.status) ?? 'new',
          userEmail: str(o.userEmail ?? o.email),
          createdAt: (o.createdAt as string | number | null) ?? null,
          notes: arr(o.notes).map((n) => {
            const nn = n as Record<string, unknown>;
            return { text: str(nn.note) ?? '', createdAt: (nn.createdAt as string | number | null) ?? null, visibleToClient: nn.visibleToClient === true };
          }),
        },
      };
    },

    getUsageAnalytics: async (params: { from?: string; to?: string } = {}): Promise<ControlCenterResult<UsageAnalytics>> => {
      const qs = new URLSearchParams();
      if (params.from) qs.set('from', params.from);
      if (params.to) qs.set('to', params.to);
      const suffix = qs.toString() ? `?${qs}` : '';
      const r = await get<UsageAnalytics>(`/admin/analytics/usage${suffix}`);
      if (r.ok) return { ok: true, status: r.status, data: normaliseUsage(r.data) };
      if (r.status !== 404 && r.status !== 501) return r;
      // Fallback: the existing GET /admin/analytics (see header).
      const fb = await get<UsageAnalytics>(`/admin/analytics${suffix}`);
      if (!fb.ok) return { ok: false, status: fb.status, unavailable: true, error: fb.error ?? r.error };
      return { ok: true, status: fb.status, data: normaliseUsage(fb.data) };
    },
    submitUsageEvent: (event: { featureKey: string; eventType: string; platform: string; appVersion?: string | null }) =>
      post('/usage-events', event),

    submitFeedback: async (fb: { message: string; type?: string; featureKey?: string; feature?: string; rating?: number | null; contactEmail?: string }): Promise<ControlCenterResult<unknown>> => {
      const type = (fb.type ?? 'feedback').replace('feature-request', 'feature_request');
      const featureKey = (fb.featureKey ?? fb.feature ?? '').trim().toLowerCase() || undefined;
      const payload = { message: fb.message, type, featureKey, rating: fb.rating ?? null, contactEmail: fb.contactEmail };
      const r = await post('/feedback', payload);
      if (r.ok) return r;
      if (r.status === 400 && featureKey && /feature key/i.test(r.error ?? '')) {
        // Unknown feature key — retry once without it; the message itself is never dropped.
        return post('/feedback', { ...payload, featureKey: undefined });
      }
      if (r.status !== 404 && r.status !== 501) return r;
      // Fallback: the existing POST /me/feedback (see header).
      return post('/me/feedback', { message: fb.message, contactEmail: fb.contactEmail });
    },
    listFeedback: async (): Promise<ControlCenterResult<FeedbackItem[]>> => {
      const r = await get<unknown>('/admin/feedback');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return {
        ok: true, status: r.status,
        data: firstList(r.data, ['feedback', 'items']).map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: (o.id as string | number) ?? '',
            feature: str(o.featureKey ?? o.feature), type: str(o.type),
            message: str(o.message) ?? '',
            rating: num(o.rating),
            status: str(o.status) ?? 'new',
            userEmail: str(o.userEmail ?? o.email),
            createdAt: (o.createdAt as string | number | null) ?? null,
            repeatCount: num(o.repeatCount),
          } satisfies FeedbackItem;
        }),
      };
    },
    updateFeedbackStatus: async (id: string | number, status: string): Promise<ControlCenterResult<unknown>> => {
      const r = await patch(`/admin/feedback/${encodeURIComponent(String(id))}`, { status });
      if (r.ok) return r;
      if (r.status !== 404 && r.status !== 501) return r;
      if (status === 'resolved') {
        // Fallback: the existing POST /admin/feedback/:id/resolve.
        return post(`/admin/feedback/${encodeURIComponent(String(id))}/resolve`, {});
      }
      return { ok: false, status: r.status, unavailable: true, error: r.error ?? 'Feedback status update is not available yet on the server.' };
    },
    addFeedbackNote: (id: string | number, note: string, visibleToClient = false) =>
      post(`/admin/feedback/${encodeURIComponent(String(id))}/notes`, { note, visibleToClient }),

    /**
     * D4 — feedback attachments (contract with D1).
     * Upload: POST /api/v1/feedback/:id/attachments, multipart field
     * `file`. The caller validates size (≤5 MB) and type (images +
     * PDF) first and shows honest errors; the server re-checks.
     * Until D1's endpoints land this answers 404/501 → `unavailable`,
     * and the UI must say the attachment was NOT saved (the feedback
     * text itself is unaffected).
     */
    uploadFeedbackAttachment: async (id: string | number, file: File): Promise<ControlCenterResult<FeedbackAttachment>> => {
      const form = new FormData();
      form.append('file', file, file.name);
      const r = await callMultipart<unknown>(`/feedback/${encodeURIComponent(String(id))}/attachments`, form);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const body = (r.data ?? {}) as Record<string, unknown>;
      const a = ((body.attachment ?? body) as Record<string, unknown>) ?? {};
      return {
        ok: true, status: r.status,
        data: {
          id: (a.id as string | number) ?? '',
          filename: str(a.filename ?? a.name) ?? file.name,
          mimeType: str(a.mimeType ?? a.mime_type),
          sizeBytes: num(a.sizeBytes ?? a.size_bytes),
          createdAt: (a.createdAt as string | number | null) ?? null,
        },
      };
    },
    /** Attachment metadata for one feedback item (admin + submitter both use this). */
    listFeedbackAttachments: async (id: string | number): Promise<ControlCenterResult<FeedbackAttachment[]>> => {
      const r = await get<unknown>(`/feedback/${encodeURIComponent(String(id))}/attachments`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return {
        ok: true, status: r.status,
        data: firstList(r.data, ['attachments', 'items']).map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: (o.id as string | number) ?? '',
            filename: str(o.filename ?? o.name) ?? 'attachment',
            mimeType: str(o.mimeType ?? o.mime_type),
            sizeBytes: num(o.sizeBytes ?? o.size_bytes),
            createdAt: (o.createdAt as string | number | null) ?? null,
          } satisfies FeedbackAttachment;
        }),
      };
    },
    /** Download URL for one attachment (same-origin GET, cookie auth). */
    feedbackAttachmentDownloadUrl: (attachmentId: string | number): string =>
      `${base}/feedback/attachments/${encodeURIComponent(String(attachmentId))}/download`,

    getAuditLog: async (): Promise<ControlCenterResult<AuditLogEntry[]>> => {
      const r = await get<unknown>('/admin/audit-log');
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      return { ok: true, status: r.status, data: firstList(r.data, ['entries', 'items', 'log']).map((x) => {
        const o = x as Record<string, unknown>;
        return {
          id: (o.id as string | number) ?? undefined,
          at: (o.at as string | number | null) ?? null,
          actor: str(o.actor), action: str(o.action) ?? '—',
          detail: str(o.detail) ?? (o.target ? `target: ${o.target}` : null) ?? str(o.result),
          target: str(o.target),
          before: (o.before ?? null) as unknown,
          after: (o.after ?? null) as unknown,
          result: str(o.result),
        };
      }) };
    },
    sendNotification: (note: { title: string; body?: string; message?: string; audience?: string; plan?: string; group?: string; userEmail?: string }) =>
      post('/admin/notifications', { title: note.title, body: note.body ?? note.message, audience: note.audience ?? 'all', plan: note.plan ?? null, group: note.group ?? null, userEmail: note.userEmail ?? null }),
    /** Announcement batches with honest delivery counts (Stage C3 — GET /api/v1/admin/notifications). */
    listAnnouncementBatches: async (params: { limit?: number; offset?: number } = {}): Promise<ControlCenterResult<{ batches: AnnouncementBatch[]; total: number }>> => {
      const q = new URLSearchParams();
      if (params.limit !== undefined) q.set('limit', String(params.limit));
      if (params.offset !== undefined) q.set('offset', String(params.offset));
      const suffix = q.toString() ? `?${q.toString()}` : '';
      const r = await get<unknown>(`/admin/notifications${suffix}`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const data = r.data as Record<string, unknown>;
      return {
        ok: true, status: r.status,
        data: {
          batches: firstList(data, ['batches']).map((x) => {
            const o = x as Record<string, unknown>;
            return {
              batchId: String(o.batchId ?? ''), title: str(o.title) ?? '', body: str(o.body) ?? '',
              audience: str(o.audience), createdBy: str(o.createdBy), createdAt: num(o.createdAt),
              recipients: num(o.recipients) ?? 0, read: num(o.read) ?? 0, unread: num(o.unread) ?? 0,
              byDeliveryStatus: (o.byDeliveryStatus ?? {}) as Record<string, number>,
              byChannel: (o.byChannel ?? {}) as Record<string, number>,
            } satisfies AnnouncementBatch;
          }),
          total: num(data.total) ?? 0,
        },
      };
    },
    /** One announcement batch + per-recipient rows (GET /api/v1/admin/notifications/:batchId). */
    getAnnouncementBatch: async (batchId: string): Promise<ControlCenterResult<{ batch: AnnouncementBatchDetail }>> => {
      const r = await get<unknown>(`/admin/notifications/${encodeURIComponent(batchId)}`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const data = r.data as Record<string, unknown>;
      const b = (data.batch ?? {}) as Record<string, unknown>;
      // NOTE: the detail response carries `recipients` as the per-row
      // ARRAY (it overwrites the summary count), so counts are derived
      // from that array, never from a number field.
      const rows = firstList(b, ['recipients']).map((x) => {
        const o = x as Record<string, unknown>;
        return {
          id: String(o.id ?? ''), userEmail: str(o.userEmail) ?? '',
          deliveryStatus: str(o.deliveryStatus) ?? '', channel: str(o.channel) ?? '',
          delivered: o.delivered === true, read: o.read === true, readAt: num(o.readAt),
          createdAt: num(o.createdAt),
        };
      });
      return {
        ok: true, status: r.status,
        data: {
          batch: {
            batchId: String(b.batchId ?? ''), title: str(b.title) ?? '', body: str(b.body) ?? '',
            audience: str(b.audience), createdBy: str(b.createdBy), createdAt: num(b.createdAt),
            recipients: rows.length, read: rows.filter((x) => x.read).length, unread: rows.filter((x) => !x.read).length,
            byDeliveryStatus: (b.byDeliveryStatus ?? {}) as Record<string, number>,
            byChannel: (b.byChannel ?? {}) as Record<string, number>,
            recipientsList: rows,
          } satisfies AnnouncementBatchDetail,
        },
      };
    },
    /**
     * Report inbox rows as shown (POST /api/v1/me/notifications/shown).
     * The inbox calls this after rendering, so the admin delivery
     * report can honestly count 'shown-in-inbox'. Own rows only.
     */
    markNotificationsShown: (ids: string[]) =>
      post('/me/notifications/shown', { ids }),
    /** Own notifications for the client inbox (Stage B2 — GET /api/v1/me/notifications). */
    listMyNotifications: async (params: { unread?: boolean; limit?: number; offset?: number } = {}): Promise<ControlCenterResult<{ notifications: MyNotification[]; total: number; unread: number }>> => {
      const q = new URLSearchParams();
      if (params.unread) q.set('unread', 'true');
      if (params.limit !== undefined) q.set('limit', String(params.limit));
      if (params.offset !== undefined) q.set('offset', String(params.offset));
      const suffix = q.toString() ? `?${q.toString()}` : '';
      const r = await get<unknown>(`/me/notifications${suffix}`);
      if (!r.ok) return { ok: false, status: r.status, unavailable: r.unavailable, error: r.error };
      const data = r.data as Record<string, unknown>;
      return {
        ok: true, status: r.status,
        data: {
          notifications: firstList(data, ['notifications']).map((x) => {
            const o = x as Record<string, unknown>;
            // FIX (26 Nov 2026, same class as Verifier-1 §9): the
            // server never sends top-level `kind` / `eventType` /
            // `type` on an inbox row — the social event kind lives
            // inside `payload.type` (server/lib/notifications.js
            // notifySocialEvent stores {type, postId, commentId,
            // actorEmail} as payload_json; admin-control-center.js
            // publicNotificationRow returns it as `payload`). Reading
            // only the top-level fields left `kind` always null, so
            // NotificationCenter could only guess the event from
            // title/body text. Read the payload kind (top-level
            // fields still win when present).
            const payload = (o.payload ?? null) as Record<string, unknown> | null;
            const payloadType = payload ? str(payload.type) : null;
            return {
              id: String(o.id ?? ''), title: str(o.title) ?? '', body: str(o.body) ?? '',
              audience: str(o.audience), deliveryStatus: str(o.deliveryStatus),
              channel: str(o.channel), delivered: o.delivered === true,
              deliveredAt: num(o.deliveredAt), read: o.read === true,
              readAt: num(o.readAt), fireAt: num(o.fireAt), createdAt: num(o.createdAt),
              kind: str(o.kind) ?? payloadType,
              eventType: str(o.eventType ?? o.type ?? payloadType),
            } satisfies MyNotification;
          }),
          total: num(data.total) ?? 0,
          unread: num(data.unread) ?? 0,
        },
      };
    },
    /** Mark one own notification read (POST /api/v1/me/notifications/:id/read). */
    markNotificationRead: (id: string) =>
      post(`/me/notifications/${encodeURIComponent(id)}/read`, {}),
    getVisibleFeatures: () => get<unknown>('/features/visible'),
  };
}

export type ControlCenterApi = ReturnType<typeof createControlCenterApi>;
