// @ts-nocheck
/**
 * Contacts + calling support (ULTIMATE MASTER §8.2, Stream S4/S8).
 *
 * - Store key `contacts.v1`, envelope `{ v: 1, contacts: Contact[] }`.
 * - USER-ENTERED ONLY: typed in Settings → Contacts, or added by voice
 *   (`add_contact`, read back for confirmation before saving). Never
 *   seeded, never imported from the device, never synced. There is no
 *   sample contact, no default contact, and no contact is ever invented:
 *   asking to call a name with no match is an honest "I don't have a
 *   contact called X" — never a guessed number.
 * - Calling is a `tel:` dialer handoff, not VoIP: the action returns
 *   `{ type: 'dial', telUrl }` and App performs the
 *   `window.location.href = tel:` handoff. This module NEVER navigates
 *   (so it is safe to call in tests), never records a call, and never
 *   claims to know whether the call connected — the browser cannot tell
 *   the app that.
 * - Phone normalisation for `tel:`: strip spaces/dashes/brackets, keep
 *   a leading `+`. The user's dialling default (PK `+92`) is prepended
 *   ONLY when the number starts with `0` — it is a SETTING, shown when
 *   confirming, never invented for a number that already has a code.
 */
export interface Contact {
  id: string;
  name: string;
  phone: string;
  lang?: string;
  /** Optional Facebook handle (username) for the Facebook call channel.
   *  User-entered only, like the phone number — never guessed. Without
   *  it the Facebook channel cannot hand off and says so honestly. */
  facebookHandle?: string;
  createdAt: number;
  source: 'manual';
}

export const CONTACTS_STORAGE_KEY = 'ali-ai-voice-agent.contacts.v1';
export const CONTACTS_VERSION = 1;

/** Dialling default shown when confirming a call (a SETTING — the
 *  integration stream surfaces it; the contacts module never invents
 *  a country code for a number that already has one). */
export const DEFAULT_DIALLING_CODE = '+92';

/** Minimum digits for a phone number to be callable. */
export const MIN_PHONE_DIGITS = 7;

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

let memoryFallback: Contact[] = [];

function readStored(): Contact[] {
  try {
    const raw = localStorage.getItem(CONTACTS_STORAGE_KEY);
    if (!raw) return [...memoryFallback];
    const parsed = JSON.parse(raw) as { v?: unknown; contacts?: unknown };
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed.contacts)) {
      return [...memoryFallback];
    }
    return (parsed.contacts as Contact[]).filter(
      (c): c is Contact =>
        typeof c === 'object' && c !== null &&
        typeof c.id === 'string' && typeof c.name === 'string' &&
        typeof c.phone === 'string' && typeof c.createdAt === 'number',
    );
  } catch {
    return [...memoryFallback];
  }
}

function writeStored(list: Contact[]): void {
  const envelope = { v: CONTACTS_VERSION, contacts: list };
  try {
    localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    memoryFallback = [...list];
  }
}

export function listContacts(): Contact[] {
  return readStored();
}

export function getContact(id: string): Contact | undefined {
  return readStored().find((c) => c.id === id);
}

export type ContactLookup =
  | { kind: 'found'; contact: Contact }
  | { kind: 'ambiguous'; matches: Contact[] }
  | { kind: 'not-found'; name: string };

function normaliseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * Look a contact up by name, in order:
 * 1. exact match, 2. case-insensitive match, 3. single unambiguous
 *    prefix match. Two or more matches at any step ⇒ `ambiguous`
 *    ("which one?") — never a guess. No match ⇒ `not-found`.
 */
export function lookupContact(name: string): ContactLookup {
  const query = normaliseName(name);
  const contacts = readStored();
  if (!query) return { kind: 'not-found', name: query };
  const exact = contacts.filter((c) => c.name === query);
  if (exact.length === 1) return { kind: 'found', contact: exact[0]! };
  if (exact.length > 1) return { kind: 'ambiguous', matches: exact };
  const lower = query.toLowerCase();
  const folded = contacts.filter((c) => c.name.toLowerCase() === lower);
  if (folded.length === 1) return { kind: 'found', contact: folded[0]! };
  if (folded.length > 1) return { kind: 'ambiguous', matches: folded };
  const prefixed = contacts.filter((c) => c.name.toLowerCase().startsWith(lower));
  if (prefixed.length === 1) return { kind: 'found', contact: prefixed[0]! };
  if (prefixed.length > 1) return { kind: 'ambiguous', matches: prefixed };
  return { kind: 'not-found', name: query };
}

/** Digits only, for validation / display. */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function isCallablePhone(phone: string): boolean {
  return phoneDigits(phone).length >= MIN_PHONE_DIGITS;
}

/**
 * Normalise a stored number for the `tel:` URL: strip spaces, dashes,
 * brackets and dots; keep a leading `+`. If the number starts with `0`,
 * replace the `0` with the dialling default (PK `+92` unless the caller
 * passes another). A number that already has a `+` — or starts with a
 * non-zero digit and no `+` — is returned as-is: a country code is
 * NEVER invented for it.
 */
export function normalizePhoneForDial(phone: string, diallingDefault: string = DEFAULT_DIALLING_CODE): string {
  const cleaned = phone.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return cleaned;
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('0')) return `${diallingDefault}${cleaned.slice(1)}`;
  return cleaned;
}

export function toTelUrl(phone: string, diallingDefault: string = DEFAULT_DIALLING_CODE): string {
  // Honesty sweep fix (25 Nov 2026): '#' must be %23 — an unencoded '#'
  // starts a URL fragment and truncates the number (e.g. USSD *123#).
  // '+' stays literal per RFC 3966.
  return `tel:${normalizePhoneForDial(phone, diallingDefault).replace(/#/g, '%23')}`;
}

/** Display form of a number for read-back (spaces/dashes stripped, nothing added). */
export function displayPhone(phone: string): string {
  return phone.trim().replace(/[\s\-().]/g, '');
}

export type AddContactResult =
  | { ok: true; contact: Contact }
  | { ok: false; reason: string };

/**
 * Save a user-entered contact. Rejects an empty name, an uncallable
 * phone (< 7 digits), and a duplicate name (case-insensitive — two
 * contacts with the same name would make "call X" ambiguous, so the
 * second one is refused with a reason instead of silently creating
 * the ambiguity). The caller (voice flow) must read the number back
 * for confirmation BEFORE calling this.
 */
export function addContact(name: string, phone: string, lang?: string, facebookHandle?: string): AddContactResult {
  const cleanName = normaliseName(name);
  if (!cleanName) return { ok: false, reason: 'A contact needs a name.' };
  if (!isCallablePhone(phone)) {
    return { ok: false, reason: `“${phone.trim()}” does not look like a phone number — it needs at least ${MIN_PHONE_DIGITS} digits.` };
  }
  const list = readStored();
  if (list.some((c) => c.name.toLowerCase() === cleanName.toLowerCase())) {
    return { ok: false, reason: `I already have a contact called “${cleanName}”.` };
  }
  const contact: Contact = {
    id: newId(),
    name: cleanName,
    phone: phone.trim(),
    lang,
    facebookHandle: typeof facebookHandle === 'string' && facebookHandle.trim() ? facebookHandle.trim() : undefined,
    createdAt: Date.now(),
    source: 'manual',
  };
  writeStored([...list, contact]);
  return { ok: true, contact };
}

export function removeContact(id: string): boolean {
  const list = readStored();
  const next = list.filter((c) => c.id !== id);
  if (next.length === list.length) return false;
  writeStored(next);
  return true;
}

/** Delete every contact. Returns how many were deleted. */
export function clearContacts(): number {
  const count = readStored().length;
  try {
    localStorage.removeItem(CONTACTS_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  memoryFallback = [];
  return count;
}

/**
 * The contact store as one object, for `ActionContext.contacts` —
 * the action modules use this, never localStorage directly.
 */
export const contactStore = {
  list: listContacts,
  get: getContact,
  lookup: lookupContact,
  add: addContact,
  remove: removeContact,
  clear: clearContacts,
};

export type ContactStore = typeof contactStore;

/* ------------------------------------------------------------------ */
/* Calling channels + handoff (MASTER FINAL BUILD, Stream 3, §F6).     */
/*                                                                      */
/* A call on the WEB is a HANDOFF ONLY — the app never places a call   */
/* itself and never claims to. The handoff URL is handed to App, which */
/* navigates to it (tel: opens the dialer, wa.me opens WhatsApp,       */
/* m.me opens Messenger). Whether the call connected is unknowable to  */
/* the browser, so no outcome ever claims it did. Call cut / pickup    */
/* ("call kaat do" / "call pick karo") are NATIVE/APK capabilities —   */
/* see CALL_CAPABILITIES in conversation/turn.ts; the web replies      */
/* honestly that they work in the APK.                                 */
/* ------------------------------------------------------------------ */

export type CallChannel = 'whatsapp' | 'facebook' | 'dialpad' | 'tel';

export const CALL_CHANNELS: CallChannel[] = ['whatsapp', 'facebook', 'dialpad', 'tel'];

/** The web handoff URL for a channel, or null when it cannot be built. */
export type CallHandoff =
  | { ok: true; url: string; channel: CallChannel; label: string }
  | { ok: false; reason: string };

/**
 * Build the handoff URL for a contact + channel. Never invents a
 * number or a handle: WhatsApp uses the stored phone (international
 * format, no `+`), Facebook needs a stored `facebookHandle` — without
 * one the result is `{ ok: false }` with the honest reason.
 */
export function buildCallHandoff(
  contact: Pick<Contact, 'phone' | 'facebookHandle'>,
  channel: CallChannel,
  diallingDefault: string = DEFAULT_DIALLING_CODE,
): CallHandoff {
  if (channel === 'whatsapp') {
    const digits = normalizePhoneForDial(contact.phone, diallingDefault).replace(/^\+/, '');
    if (phoneDigits(digits).length < MIN_PHONE_DIGITS) {
      return { ok: false, reason: 'That contact has no callable phone number for WhatsApp.' };
    }
    return { ok: true, url: `https://wa.me/${phoneDigits(digits)}`, channel, label: 'WhatsApp' };
  }
  if (channel === 'facebook') {
    const handle = typeof contact.facebookHandle === 'string' ? contact.facebookHandle.trim() : '';
    if (!handle) {
      return {
        ok: false,
        reason: 'I do not have a Facebook profile for this contact — add their Facebook username in Settings first, or call on WhatsApp or the dial pad instead.',
      };
    }
    return { ok: true, url: `https://m.me/${encodeURIComponent(handle)}`, channel, label: 'Facebook' };
  }
  // dialpad / tel: the phone dialer.
  return { ok: true, url: toTelUrl(contact.phone, diallingDefault), channel, label: 'Dial pad' };
}

/** Handoff URL for a bare (dictated) number — same honesty rules. */
export function buildNumberHandoff(
  phone: string,
  channel: CallChannel,
  diallingDefault: string = DEFAULT_DIALLING_CODE,
): CallHandoff {
  return buildCallHandoff({ phone }, channel, diallingDefault);
}

/* ------------------------------------------------------------------ */
/* Dictated numbers (§F6: "mobile number note karo ...").               */
/*                                                                      */
/* Speech recognition usually returns digits ("0300 1234567"), but    */
/* sometimes words ("zero three zero zero ..."). Both are accepted:    */
/* digit runs are kept, English + Roman-Urdu number words zero–nine    */
/* are mapped. The result must be 7–15 digits, or it is rejected with  */
/* a reason — a short or garbled dictation is never dialled.           */
/* ------------------------------------------------------------------ */

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', oh: '0', o: '0',
  one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9',
  sifar: '0', safar: '0', ek: '1', aik: '1', do: '2', teen: '3',
  chaar: '4', char: '4', paanch: '5', panch: '5', chhe: '6', che: '6',
  saat: '7', sat: '7', aath: '8', ath: '8', nau: '9', naw: '9',
};

export type DictatedNumber =
  | { ok: true; digits: string }
  | { ok: false; reason: string };

export function parseDictatedNumber(text: string): DictatedNumber {
  const tokens = text.toLowerCase().replace(/[^a-z0-9\s+]/g, ' ').split(/\s+/).filter(Boolean);
  let digits = '';
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      digits += token;
    } else if (NUMBER_WORDS[token] !== undefined) {
      digits += NUMBER_WORDS[token];
    }
    // Any other word (e.g. "mobile", "number", "note karo") is ignored:
    // the dictation is the digit/word run inside the sentence.
  }
  // A leading '+' is kept out of `digits`; the dialling rule in
  // normalizePhoneForDial handles the 0 → +92 replacement at handoff.
  if (digits.length < MIN_PHONE_DIGITS) {
    return { ok: false, reason: `I could only hear ${digits.length} digits — a phone number needs at least ${MIN_PHONE_DIGITS}. Please say the full number again.` };
  }
  if (digits.length > 15) {
    return { ok: false, reason: `That sounds like ${digits.length} digits, which is too many for a phone number — please say it again slowly.` };
  }
  return { ok: true, digits };
}
