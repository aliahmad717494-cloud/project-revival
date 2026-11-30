// @ts-nocheck
/**
 * S3 — H3-16 Screen understanding (in-app) + H3-17 Photo search +
 * H3-18 Barcode/QR scan.
 *
 * H3-16: describe the current panel/screen from the live DOM on voice
 * request ("what is on my screen?"). The pure function takes a flat
 * list of visible elements (headings + controls) — the panel builds
 * that list from the real DOM, so nothing is described that is not
 * actually on screen.
 * H3-17: search the user's uploaded/local media by filename/date —
 * NO AI tagging; the label says so.
 * H3-18: BarcodeDetector API where supported + manual entry fallback;
 * browser support is labelled honestly.
 */
export interface ScreenElement {
  tag: string; // 'h1' | 'h2' | 'button' | 'input' | ...
  text: string;
  visible: boolean;
}

export function describeScreen(elements: ScreenElement[]): string {
  const visible = elements.filter((e) => e.visible && e.text.trim());
  if (visible.length === 0) return 'Your screen is empty right now — nothing to describe.';
  const headings = visible.filter((e) => /^h[123]$/.test(e.tag)).map((e) => e.text.trim());
  const controls = visible.filter((e) => /^(button|input|select|a)$/.test(e.tag)).map((e) => e.text.trim()).filter(Boolean);
  const parts: string[] = [];
  if (headings.length > 0) parts.push(`Headings: ${headings.slice(0, 5).join(', ')}`);
  if (controls.length > 0) parts.push(`Controls you can use: ${controls.slice(0, 8).join(', ')}`);
  if (parts.length === 0) parts.push(`On screen: ${visible.slice(0, 8).map((e) => e.text.trim()).join(', ')}`);
  return parts.join('. ') + '.';
}

export interface LocalMediaItem {
  name: string;
  /** ISO date string, e.g. '2026-11-17'. */
  date: string;
  url?: string;
}

/** H3-17: filename/date search only — no AI tagging (labelled in UI). */
export function searchLocalPhotos(items: LocalMediaItem[], query: string): LocalMediaItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((it) => it.name.toLowerCase().includes(q) || it.date.includes(q));
}

export const PHOTO_SEARCH_NOTE = 'Searches your photos by filename and date only — no AI tagging.';

export function barcodeDetectorSupported(): boolean {
  try {
    return typeof window !== 'undefined' && 'BarcodeDetector' in window;
  } catch { return false; }
}

export const BARCODE_NOTE =
  'Barcode/QR scanning uses your browser’s BarcodeDetector where supported (Chrome/Edge on Android); otherwise type the code in manually.';
