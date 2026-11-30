// @ts-nocheck
/**
 * §AG merge (20 Nov 2026): `qrcode` ships no bundled types and
 * @types/qrcode is not installed (no new dependency). This minimal
 * ambient declaration covers the two calls the app makes
 * (toDataURL / toString); anything else is `any` by design, not by
 * accident — the QR data URL is verified by the S4 tests.
 */
declare module 'qrcode' {
  const qrcode: {
    toDataURL(text: string, options?: Record<string, unknown>): Promise<string>;
    toString(text: string, options?: Record<string, unknown>): Promise<string>;
  };
  export default qrcode;
}
