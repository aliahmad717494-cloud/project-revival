// @ts-nocheck
/**
 * Copy-a-price helpers (§AJ Stream 4, 21 Nov 2026 — Ali's order).
 *
 * The prices board / crypto panel let the user copy a short
 * ready-to-send text for exactly five main prices — petrol, diesel,
 * BTC, Ethereum, gold — so it can be pasted to someone (e.g.
 * WhatsApp). Copy is UI-only: no server call, no extra fetch.
 *
 * Text format: "<Label>: <price> — checked <date>"
 * (e.g. "Petrol: Rs 323/L — checked 20 Nov 2026"). The date comes
 * from the value's own lastUpdated/fetchedAt, never hardcoded and
 * never invented — when a value has no timestamp the "— checked …"
 * suffix is omitted rather than faked.
 *
 * Pure and unit-testable: buildCopyText / formatCheckedDate take
 * plain values; copyTextToClipboard is the only impure part
 * (navigator.clipboard.writeText with a textarea + execCommand
 * fallback for older browsers) and takes an injectable env so
 * tests can drive both paths without a real clipboard.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "20 Nov 2026" (UTC) from a millisecond timestamp, or null when
 * there is no usable timestamp. Never invents a date.
 */
export function formatCheckedDate(fetchedAt: number | null | undefined): string | null {
  if (typeof fetchedAt !== 'number' || !Number.isFinite(fetchedAt)) return null;
  const d = new Date(fetchedAt);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * "<Label>: <priceText> — checked <date>". Returns null when there
 * is no price text to copy. When the value has no timestamp the
 * date suffix is omitted (never faked).
 */
export function buildCopyText(
  label: string,
  priceText: string | null | undefined,
  fetchedAt: number | null | undefined,
): string | null {
  if (typeof priceText !== 'string' || !priceText.trim()) return null;
  const date = formatCheckedDate(fetchedAt);
  return date ? `${label}: ${priceText} — checked ${date}` : `${label}: ${priceText}`;
}

export interface ClipboardEnv {
  navigator?: { clipboard?: { writeText?: (text: string) => Promise<void> } } | null;
  document?: Document | null;
}

/**
 * Copy text to the clipboard. Tries navigator.clipboard.writeText
 * first; falls back to a hidden textarea + document.execCommand('copy')
 * for older browsers. Returns true when the text was copied, false
 * otherwise. Never throws.
 */
export async function copyTextToClipboard(text: string, env: ClipboardEnv = {}): Promise<boolean> {
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
  const doc = env.document ?? (typeof document !== 'undefined' ? document : null);
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the textarea path.
  }
  try {
    if (!doc) return false;
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    doc.body.appendChild(ta);
    ta.select();
    const ok = doc.execCommand('copy');
    doc.body.removeChild(ta);
    return ok === true;
  } catch {
    return false;
  }
}

/** Build the copy text for one price and copy it. False when there is nothing to copy or the copy failed. */
export async function copyPrice(
  label: string,
  priceText: string | null | undefined,
  fetchedAt: number | null | undefined,
  env: ClipboardEnv = {},
): Promise<boolean> {
  const text = buildCopyText(label, priceText, fetchedAt);
  if (text === null) return false;
  return copyTextToClipboard(text, env);
}
