// @ts-nocheck
/**
 * TXS auth boundary (Stream 8 — TXS/TEMPO CONNECTION, completion item 13).
 *
 * The voice agent has no TXS account system of its own and never signs in
 * to TXS itself. A TXS call needs the SIGNED-IN USER'S OWN Supabase
 * access token (JWT) — the token TXS issued when that user signed in to
 * TXS / Tempo with their own account.
 *
 * How a token gets here (runtime-supplied only, never invented):
 * - The user signs in to TXS / Tempo in their own browser, copies their
 *   access token from their TXS session, and pastes it into
 *   Settings → Commands & Integrations → TXS / Tempo connection.
 * - The token lives in memory + sessionStorage (this tab only). It is
 *   NEVER written to localStorage (so it does not survive a browser
 *   restart), never logged, never sent anywhere except the loopback
 *   voice-agent server's /api/v1/txs/call proxy, which forwards it to
 *   TXS as that call's `accessToken` — exactly how TXS's own client
 *   authenticates (server/src/actions.ts: `authRequest`, verified by
 *   the Supabase Auth API server-side).
 * - No password is ever collected here, no account is ever invented,
 *   and no service-role / service key is used anywhere.
 *
 * The token is validated for SHAPE only (three dot-separated base64url
 * segments, ≤ 4096 chars — the same bound TXS enforces). Shape is not
 * proof: only TXS itself can say whether the token is still valid, and
 * it does — an expired/revoked token comes back as `unauthorized`.
 */

const STORAGE_KEY = 'ali-ai-voice-agent.txs-access-token';
const MAX_TOKEN_LENGTH = 4096;

let memoryToken: string | null = null;

function storageAvailable(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && typeof sessionStorage.getItem === 'function';
  } catch {
    return false;
  }
}

function readStored(): string | null {
  if (!storageAvailable()) return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

function writeStored(token: string | null): void {
  if (!storageAvailable()) return;
  try {
    if (token === null) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, token);
  } catch {
    /* Storage unavailable (private mode, quota) — memory still holds it. */
  }
}

/** Shape check only: `header.payload.signature`, base64url segments, ≤ 4096 chars. */
export function isPlausibleTxsAccessToken(token: unknown): token is string {
  if (typeof token !== 'string') return false;
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  return parts.every((p) => p.length > 0 && /^[A-Za-z0-9_-]+$/.test(p));
}

/**
 * Store a runtime-supplied TXS access token. Returns false (and stores
 * nothing) when the value does not look like a JWT — the caller shows
 * the honest "that does not look like a TXS access token" message.
 */
export function setTxsAccessToken(raw: unknown): boolean {
  if (!isPlausibleTxsAccessToken(raw)) return false;
  memoryToken = raw;
  writeStored(raw);
  return true;
}

/** The stored token, or null when none was supplied this session. Never logs it. */
export function getTxsAccessToken(): string | null {
  if (memoryToken !== null) return memoryToken;
  const stored = readStored();
  if (stored !== null && isPlausibleTxsAccessToken(stored)) {
    memoryToken = stored;
    return stored;
  }
  return null;
}

export function hasTxsAccessToken(): boolean {
  return getTxsAccessToken() !== null;
}

/** Forget the token (memory + sessionStorage). TXS calls stop until a new one is pasted. */
export function clearTxsAccessToken(): void {
  memoryToken = null;
  writeStored(null);
}

/** Test seam: forget everything without touching storage expectations. */
export function resetTxsAuthForTests(): void {
  memoryToken = null;
  writeStored(null);
}
