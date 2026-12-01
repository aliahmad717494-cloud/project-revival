// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — shared types + the Db interface.
//
// Design: handler modules depend ONLY on this Db interface, never on
// supabase-js directly. The Deno entrypoint of each function builds
// the real Db over supabase-js (see _shared/db.ts); tests inject an
// in-memory mock Db (see tests/_mock.ts). That keeps every handler
// unit-testable with no network and no real keys.
import type { LoginAttemptState } from "./login-policy.ts";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePassword,
} from "./login-policy.ts";
export interface Profile {
  id: string;
  email: string;
  name: string | null;
  country: string | null;
  mobile: string | null;
  role: "admin" | "user";
  clientUid: string | null;
  /** Account standing (migration 0011 `profiles.status`). Absent on
   * rows read before the column existed — treat as 'active'. */
  status?: "active" | "suspended" | null;
}

export interface Plan {
  id: string;
  name: string;
  priceUsd: number;
  dailyLimit: number | null;
  maxAutomations: number;
  uploadsPerDay: number | null;
  features: string[];
}

export interface KbFact {
  id: string;
  category: string;
  language: string;
  question: string;
  patterns: string[];
  answer: string;
}

export interface DailyValue {
  key: string;
  value: unknown;
  source: string;
  effectiveDate: string | null;
  fetchedAt: number;
  stale: boolean;
}

export interface LogicalRow {
  id: string;
  responseText: string | null;
  answerLayer: string | null;
  status: string;
}

export interface ReserveResult {
  allowed: boolean;
  used: number;
  effectiveLimit: number;
  effectiveFrom: string;
}

export interface ApiCallStatus {
  effectiveLimit: number;
  effectiveFrom: string;
  used: number;
  remaining: number;
  globalLimit: number | null;
  userOverride: number | null;
  defaultLimit: number;
  day: string;
}

export interface CmcDailyState {
  day: string;
  slots: number[];
  emergency: boolean;
}

// Daily Briefing (migration 0012, 25 Nov 2026 — P6). Settings are
// keyed by the Supabase Auth user id, not by email (migration 0007
// rule: the acting user comes only from the validated JWT). `features`
// is the client config object: { <feature>: true | false |
// { enabled, thresholds?, topic? } }. `createdAt` is an ISO string
// (timestamptz on the Postgres side).
export interface BriefingSettings {
  userId: string;
  time: string;
  features: Record<string, unknown>;
}

export interface BriefingAdminFeature {
  feature: string;
  enabled: boolean;
  locked: boolean;
  addedBy: string | null;
  createdAt: string;
}

export interface FeedbackNote {
  id: number;
  feedbackId: number;
  authorEmail: string;
  note: string;
  createdAt: string;
}

export interface FeedbackItem {
  id: number;
  userEmail: string;
  clientUid: string | null;
  message: string;
  contactEmail: string | null;
  status: "new" | "open" | "reviewing" | "planned" | "resolved" | "rejected";
  type: "feedback" | "rating" | "problem" | "feature_request" | "improvement";
  rating: number | null;
  featureKey: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  notes?: FeedbackNote[];
}

/** One admin_audit_log row, as returned by GET /audit in
 * admin-accounts. The table (drizzle 0001) timestamps rows with `at`,
 * not `created_at` — the Db maps `at` onto `createdAt` here. */
export interface AdminAuditRow {
  id?: number | string;
  actor: string;
  action: string;
  target: string | null;
  after: Record<string, unknown> | null;
  result: string;
  createdAt?: string | null;
}

export interface Db {
  // profiles / identity
  getProfile(userId: string): Promise<Profile | null>;
  getProfileByEmail(email: string): Promise<Profile | null>;
  getProfileByClientUid(uid: string): Promise<Profile | null>;
  createProfile(p: {
    id: string;
    email: string;
    name?: string | null;
    country?: string | null;
    role?: "admin" | "user";
    clientUid?: string | null;
  }): Promise<Profile>;
  updateProfile(userId: string, patch: Partial<Pick<Profile, "name" | "country" | "role" | "clientUid">>): Promise<Profile | null>;
  isAdmin(userId: string): Promise<boolean>;
  countAdmins(): Promise<number>;
  createAdminRow(userId: string, email: string): Promise<void>;
  /** Remove one app_admins row. Returns true when a row was removed. */
  deleteAdminRow(userId: string): Promise<boolean>;
  /** Delete the Supabase Auth user (GoTrue Admin). Sessions and
   * sign-in die at the Auth layer; the caller's profile/plan/admin
   * rows are removed separately by the handler. */
  deleteAuthUser(userId: string): Promise<void>;
  /** Delete the profiles row. Content rows (feedback, chat history)
   * are deliberately NOT deleted — see admin-accounts. */
  deleteProfile(userId: string): Promise<void>;
  createAuthUser(email: string, password: string): Promise<{ userId: string }>;
  // plans / limits
  listPlans(): Promise<Plan[]>;
  getUserPlan(userId: string): Promise<{ planId: string | null; plan: Plan | null }>;
  countLogicalToday(userId: string, day: string): Promise<number>;
  getLogicalByIdempotency(userId: string, key: string): Promise<LogicalRow | null>;
  recordCountedChat(args: {
    userId: string;
    userEmail: string;
    idempotencyKey: string;
    lang: string;
    providerId: string | null;
    modelUsed: string | null;
    status: "ok" | "provider_error" | "policy_blocked";
    responseText: string;
    answerLayer: string;
    attempts: number;
    spendCredit: boolean;
  }): Promise<{ id: string; isFirst: boolean; spent: boolean }>;
  listKnowledgeFacts(): Promise<KbFact[]>;
  reserveApiCall(userId: string, day: string): Promise<ReserveResult>;
  reserveFreeFeatureUse(userId: string, feature: string, day: string): Promise<ReserveResult>;
  getApiCallStatus(userId: string, day: string): Promise<ApiCallStatus>;
  // referrals
  getReferralBonus(): Promise<number>;
  nextClientUid(): Promise<string>;
  referralBalance(userId: string): Promise<number>;
  recordReferralJoin(refCode: string, referredUserId: string, referredEmail: string, deviceId: string | null): Promise<{ recorded: boolean; status: string }>;
  activateReferral(referredUserId: string): Promise<{ activated: boolean; bonus: number }>;
  // prices cache
  getDailyValue(key: string): Promise<DailyValue | null>;
  setDailyValue(key: string, value: unknown, source: string, effectiveDate: string | null, fetchedAt: number, stale: boolean): Promise<void>;
  getPreviousPrice(itemKey: string): Promise<{ value: unknown; fetchedAt: number } | null>;
  savePreviousPrice(itemKey: string, value: unknown, fetchedAt: number): Promise<void>;
  // CMC state (real tables, not JSON blobs — audit §2.3)
  getCmcDailyState(today: string): Promise<CmcDailyState>;
  recordCmcDailySlotUse(slotNo: number, emergency: boolean, today: string): Promise<void>;
  getCmcKeepalive(slotNo: number): Promise<string | null>;
  setCmcKeepalive(slotNo: number, day: string): Promise<void>;
  getCmcSlotUsage(slotNo: number, month: string): Promise<number>;
  recordCmcSlotUsage(slotNo: number, month: string): Promise<void>;
  // login-attempt protection (migration 0010, 24 Nov 2026) — the
  // server-side counter behind the auth-guard Edge Function. Keys are
  // SHA-256 hashes of (normalized email + client IP), computed in the
  // function; the raw email never reaches the table.
  getLoginAttempt(keyHash: string): Promise<LoginAttemptState>;
  recordLoginAttempt(keyHash: string, success: boolean): Promise<LoginAttemptState>;
  // --- Feedback (P0-3, 28 Nov 2026) ---
  // client_feedback + feedback_notes (migration 0011). Notes are
  // internal-only on the Supabase path (no visible_to_client column).
  submitFeedback(args: {
    userEmail: string;
    clientUid: string | null;
    message: string;
    contactEmail: string | null;
    type: "feedback" | "rating" | "problem" | "feature_request" | "improvement";
    rating: number | null;
    featureKey: string | null;
  }): Promise<FeedbackItem>;
  countFeedbackToday(userEmail: string, dayStartIso: string): Promise<number>;
  findRecentDuplicateFeedback(userEmail: string, message: string, sinceIso: string): Promise<FeedbackItem | null>;
  listOwnFeedback(userEmail: string, limit: number, offset: number): Promise<{ items: FeedbackItem[]; total: number }>;
  listFeedbackAdmin(args: { status: string | null; type: string | null; limit: number; offset: number }): Promise<{ items: FeedbackItem[]; total: number }>;
  getFeedbackWithNotes(id: number): Promise<FeedbackItem | null>;
  setFeedbackStatus(id: number, status: FeedbackItem["status"], by: string | null): Promise<FeedbackItem | null>;
  addFeedbackNote(id: number, note: string, by: string): Promise<FeedbackNote | null>;
  // --- Feedback keyed by Auth user id (Batch A, 1 Dec 2026) ---
  // Same rows as the email-keyed methods above, but the caller
  // passes the Auth user id and the Db resolves the user's CURRENT
  // email (GoTrue Admin getUserById, profiles fallback) and reads /
  // writes by that email. NO schema change: migration 0011 has
  // user_email only on client_feedback and author_email only on
  // feedback_notes. Honest limit: ownership follows the current
  // email — a user who changes their Auth email will not see
  // pre-change rows under /mine until a user_id column + backfill
  // migration lands (see staging-f/_SHARED-NOTES.md).
  submitFeedbackByUser(args: {
    userId: string;
    clientUid: string | null;
    message: string;
    contactEmail: string | null;
    type: "feedback" | "rating" | "problem" | "feature_request" | "improvement";
    rating: number | null;
    featureKey: string | null;
  }): Promise<FeedbackItem>;
  countFeedbackTodayByUser(userId: string, dayStartIso: string): Promise<number>;
  findRecentDuplicateFeedbackByUser(userId: string, message: string, sinceIso: string): Promise<FeedbackItem | null>;
  listOwnFeedbackByUser(userId: string, limit: number, offset: number): Promise<{ items: FeedbackItem[]; total: number }>;
  /** Note author is the acting admin's user id; the Db stores their
   * resolved email in feedback_notes.author_email (the column the
   * schema actually has). */
  addFeedbackNoteByUser(id: number, note: string, byUserId: string): Promise<FeedbackNote | null>;
  // --- Usage events (coordinator, 1 Dec 2026) ---
  // Standalone writer for the usage-events function. The table
  // (drizzle 0001) is keyed by user_email, not user_id, and has no
  // meta column — the handler resolves the email from the JWT and
  // drops meta. eventType is the table's event_type check set.
  recordUsageEvent(args: {
    userEmail: string;
    featureKey: string;
    eventType: "view" | "use" | "complete" | "error" | "abandon";
    platform: "website" | "android";
    appVersion: string | null;
    plan: string;
  }): Promise<void>;
  // --- Suspended-account enforcement (S-1/S-2/S-5, 28 Nov 2026) ---
  // `profiles.status` (migration 0011, 'active' | 'suspended'). The
  // service role reads it — RLS never blocks the check, and a missing
  // profile row means 'active' (the row is created by auth-bridge on
  // first sign-in). Admin-accounts writes it + the Auth ban.
  getAccountStatus(userId: string): Promise<"active" | "suspended">;
  setAccountStatus(userId: string, status: "active" | "suspended"): Promise<void>;
  /** Auth-layer ban (the only mechanism that stops fresh sign-ins and
   * invalidates sessions). true = ban (long ban_duration), false = clear. */
  setAuthBan(userId: string, banned: boolean): Promise<void>;
  /** Admin plan assignment (user_subscriptions upsert). Null planId removes. */
  assignUserPlan(userId: string, planId: string | null, updatedBy: string | null): Promise<void>;
  /** Admin user list (profiles, service role, newest first). */
  listProfiles(limit: number, offset: number): Promise<{ profiles: Profile[]; total: number }>;
  /** Append-only admin audit (migration 0011 admin_audit_log). */
  insertAdminAudit(actor: string, action: string, target: string | null, after: Record<string, unknown> | null, result: string): Promise<void>;
  /** Admin audit read (admin-accounts GET /audit). Newest first
   * (table timestamp column is `at`). Filters are exact matches. */
  listAdminAudit(args: { actor: string | null; action: string | null; limit: number; offset: number }): Promise<{ items: AdminAuditRow[]; total: number }>;
  // Daily Briefing (migration 0012, 25 Nov 2026 — P6). Settings are
  // per-user (one row per Auth user id); admin features are global
  // (one row per feature name). Writes go through the service role
  // inside the briefing function; reads are user-scoped.
  getBriefingSettings(userId: string): Promise<BriefingSettings | null>;
  saveBriefingSettings(userId: string, time: string, features: Record<string, unknown>): Promise<BriefingSettings>;
  listBriefingAdminFeatures(): Promise<BriefingAdminFeature[]>;
  upsertBriefingAdminFeature(feature: string, enabled: boolean, locked: boolean, addedBy: string): Promise<BriefingAdminFeature>;
  deleteBriefingAdminFeature(feature: string): Promise<boolean>;
}

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function utcMonth(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}

/** The admin email (binding, Ali 21 Nov 2026 ~06:48 PKT): ONE admin
 * email + password everywhere. 494motors@gmail.com is the ONLY admin
 * email. It is a routing constant, never a credential — the password
 * is Ali's own chosen password, entered by him at setup, and is
 * NEVER stored, seeded, defaulted, or written anywhere in this repo. */
export const ADMIN_EMAIL = "494motors@gmail.com";

/** New passwords are 8–15 characters (Ali, 24 Nov 2026 ~16:21 PKT —
 *  binding; SUPERSEDES the 8–20 rule from the same day and the earlier
 *  N13 9–15 rule for website auth
 *  flows). Single source of truth: ./login-policy.ts — the same
 *  constants the browser enforces in SignupPage. Existing stored
 *  passwords keep working for login even if outside 8–15: login
 *  never validates length. Supabase Auth itself defaults to a minimum
 *  of 6 (GOTRUE_PASSWORD_MIN_LENGTH) — our 8 is stricter, so nothing
 *  is weakened; the 15 max is app-only (GoTrue sets no maximum). */
export const PASSWORD_MIN = PASSWORD_MIN_LENGTH;
export const PASSWORD_MAX = PASSWORD_MAX_LENGTH;

export function validateAdminPassword(password: unknown): string | null {
  return validatePassword(password);
}
