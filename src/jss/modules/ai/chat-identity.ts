// @ts-nocheck
/**
 * Chat user identity — the Admin-assigned email (Stream 6).
 *
 * The app has NO accounts and NO sign-in. Per-user chat limits are keyed
 * by an email the Admin types in the Admin Panel; the server trusts it
 * only because the chat server is loopback-only on Ali's own machine
 * (design §4.3, §6.1). This store holds that one email on this device.
 *
 * When no email is assigned, voice turns and the client chat send the
 * documented single-device placeholder 'local@device.local' (see
 * src/modules/ai/http-client.ts LOCAL_DEVICE_EMAIL). That placeholder is
 * a shared identity: every message from this device counts under it, so
 * per-user limits cannot distinguish users until the Admin assigns an
 * email. The UI says so wherever the placeholder is in effect — it is
 * never presented as an account.
 *
 * This store never holds a key, a secret, or any credential.
 */

export const CHAT_USER_EMAIL_KEY = 'ali-ai-voice-agent.chat-user-email.v1';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let memoryEmail: string | null = null;

/** True when the value is a well-formed email address (same shape rule the server enforces). */
export function isValidChatEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim().toLowerCase());
}

/** Normalise an email the way the server does (trim + lower-case). */
export function normaliseChatEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** The Admin-assigned chat email on this device, or null when none is assigned. */
export function loadChatUserEmail(): string | null {
  try {
    const stored = localStorage.getItem(CHAT_USER_EMAIL_KEY);
    if (stored === null || stored === '') return memoryEmail;
    return isValidChatEmail(stored) ? normaliseChatEmail(stored) : memoryEmail;
  } catch {
    return memoryEmail;
  }
}

/**
 * Save the Admin-assigned email (null clears it). Returns an error string
 * when the value is not a valid email, and saves nothing in that case.
 */
export function saveChatUserEmail(email: string | null): { ok: true } | { ok: false; reason: string } {
  if (email === null || email.trim() === '') {
    try { localStorage.removeItem(CHAT_USER_EMAIL_KEY); } catch { memoryEmail = null; }
    memoryEmail = null;
    return { ok: true };
  }
  if (!isValidChatEmail(email)) {
    return { ok: false, reason: 'Enter a valid email address, e.g. ali@example.com.' };
  }
  const normalised = normaliseChatEmail(email);
  try { localStorage.setItem(CHAT_USER_EMAIL_KEY, normalised); } catch { memoryEmail = normalised; }
  memoryEmail = normalised;
  return { ok: true };
}

/** Test seam: clear the stored email (memory + localStorage). */
export function resetChatUserEmail(): void {
  memoryEmail = null;
  try { localStorage.removeItem(CHAT_USER_EMAIL_KEY); } catch { /* storage unavailable */ }
}
