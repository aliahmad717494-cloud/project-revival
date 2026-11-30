// @ts-nocheck
/**
 * Contact lookup by phone number for the dial flow (backlog §Z).
 *
 * The read-back names the saved contact when the dictated number
 * matches one ("ye number Bilal ka hai — 0300…") — helpful, never
 * required. Matching is digit-based and tolerant of the usual
 * spellings of the same number: a leading 0 vs the +92 international
 * form ("03001234567" matches "+923001234567" and "923001234567"),
 * spaces, dashes and brackets are ignored. The match is exact on the
 * significant digits — a partial / suffix match is never used, so a
 * dictated number can never be attributed to the wrong contact.
 *
 * Uses the caller's contact store (the same on-device store the call
 * flow uses); never invents a contact, never reads the device
 * address book.
 */
import { phoneDigits, type ContactStore } from '../contacts/contacts';

function significantDigits(digits: string): string {
  const d = digits.replace(/\D/g, '');
  // A Pakistani 0-trunk number and its +92 form are the same number:
  // drop the trunk 0, drop a leading 92 country code when the rest is
  // a 10-digit national number. Anything else is compared as-is.
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  if (d.length === 12 && d.startsWith('92')) return d.slice(2);
  return d;
}

/**
 * Find the saved contact whose phone number is the dictated number,
 * or null. Two saved contacts can never share a number (the store
 * refuses duplicate names, and a duplicate number still matches the
 * first stored — the read-back names them; the number itself is what
 * gets dialled, so a duplicate cannot misdial).
 */
export function findContactByPhone(store: ContactStore, digits: string): { name: string; phone: string } | null {
  const wanted = significantDigits(phoneDigits(digits));
  if (wanted.length < 7) return null;
  let list: Array<{ name: string; phone: string }> = [];
  try {
    list = store.list();
  } catch {
    return null;
  }
  for (const c of list) {
    if (significantDigits(phoneDigits(c.phone)) === wanted) {
      return { name: c.name, phone: c.phone };
    }
  }
  return null;
}
