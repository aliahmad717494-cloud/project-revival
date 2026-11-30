// @ts-nocheck
/**
 * Tools §AG Stream 4 — QR generation (#45, #59) + scan support (#44).
 *
 * - Generation: `qrcode` 1.5.4 (MIT) — renders a data URL locally, no network.
 * - Scanning: `html5-qrcode` 2.3.8 (Apache-2.0) — camera scan in the panel.
 *   The library is imported lazily inside `createQrScanner` so unit tests
 *   (Node) never load camera code.
 */

/** PERFORMANCE v2 (29 Nov 2026): `qrcode` loads only when a QR is actually
 *  generated — the static import used to pull the whole ~401 kB vendor-qr
 *  chunk into the first-open graph via QrToolsPanel. Signature, errors
 *  and output are unchanged. `html5-qrcode` was already lazy (see
 *  createQrScanner below). */

export interface QrGenerateOptions {
  /** QR error-correction level. M is the default balance of size vs robustness. */
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  /** Pixel width of the rendered image. */
  width?: number;
  margin?: number;
  dark?: string;
  light?: string;
}

const MAX_QR_TEXT_LENGTH = 2000;

/** Render text as a PNG data URL. Throws on empty / over-long text — never a broken QR. */
export async function generateQrDataUrl(text: string, opts: QrGenerateOptions = {}): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('QR code needs some text — type something first.');
  if (trimmed.length > MAX_QR_TEXT_LENGTH) {
    throw new Error(`That text is too long for a QR code (${trimmed.length} characters — max ${MAX_QR_TEXT_LENGTH}).`);
  }
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(trimmed, {
    errorCorrectionLevel: opts.errorCorrectionLevel ?? 'M',
    width: opts.width ?? 256,
    margin: opts.margin ?? 2,
    color: { dark: opts.dark ?? '#000000', light: opts.light ?? '#ffffff' },
  });
}

/** What a scanned QR payload looks like to the app: raw text + a Wi-Fi parse when it matches. */
export interface ScannedQr {
  rawText: string;
  isWifi: boolean;
  isUrl: boolean;
}

export function classifyScannedQr(rawText: string): ScannedQr {
  const text = rawText.trim();
  return {
    rawText: text,
    isWifi: text.startsWith('WIFI:'),
    isUrl: /^https?:\/\//i.test(text),
  };
}

/** Lazily create an html5-qrcode scanner bound to a DOM element id. The caller owns start/stop and must stop it on unmount. */
export async function createQrScanner(elementId: string): Promise<{
  start: (onScan: (text: string) => void, onError?: (message: string) => void) => Promise<void>;
  stop: () => Promise<void>;
  clear: () => void;
}> {
  const { Html5Qrcode } = await import('html5-qrcode');
  const scanner = new Html5Qrcode(elementId);
  return {
    async start(onScan, onError) {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText: string) => onScan(decodedText),
        (errorMessage: string) => onError?.(errorMessage),
      );
    },
    async stop() {
      try {
        await scanner.stop();
      } catch {
        /* already stopped */
      }
    },
    clear() {
      try {
        scanner.clear();
      } catch {
        /* already cleared */
      }
    },
  };
}
