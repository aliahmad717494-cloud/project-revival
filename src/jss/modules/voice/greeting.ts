// @ts-nocheck
/**
 * Owner-name addressing (MASTER FINAL BUILD, Stream 3, §E6).
 *
 * The owner's name is collected at sign-up (Stream 2, `users.name`).
 * This module turns it into respectful addressing, per language, so
 * the assistant addresses the owner by name in most conversations —
 * "Ji Ali sahab, ..." — instead of a bare greeting.
 *
 * Pure functions, no I/O: `formatAddress` is the address fragment,
 * `addressPrefix` is the same fragment with a trailing separator,
 * ready to prepend to a reply. A blank/unknown name addresses nobody
 * (empty string) — never "Ji sahab" with no name, never a guessed one.
 */
import type { LanguageId } from '../language/registry';
import type { ReplyVariant } from '../command-engine/replies';

function cleanName(name: string | null | undefined): string {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
}

/**
 * Respectful address for the owner, e.g. `Ji Ali sahab` (Roman Urdu),
 * `جی علی صاحب` (Urdu script), `Ali` (English — first name only, the
 * respectful form in English is the name itself).
 */
export function formatAddress(
  name: string | null | undefined,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  const clean = cleanName(name);
  if (!clean) return '';
  switch (language) {
    case 'ur':
      return variant === 'roman' ? `Ji ${clean} sahab` : `جی ${clean} صاحب`;
    case 'pa':
    case 'hi':
      return `Ji ${clean} sahab`;
    case 'ar':
      return `يا ${clean}`;
    case 'it':
    case 'en':
    default:
      return clean;
  }
}

/**
 * The address as a reply prefix, e.g. `Ji Ali sahab, ` / `جی علی صاحب، `.
 * Empty when there is no name to address.
 */
export function addressPrefix(
  name: string | null | undefined,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  const addressed = formatAddress(name, language, variant);
  if (!addressed) return '';
  if (language === 'ur' && variant === 'script') return `${addressed}، `;
  if (language === 'ar') return `${addressed}، `;
  return `${addressed}, `;
}
