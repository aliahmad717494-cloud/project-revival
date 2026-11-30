// @ts-nocheck
/**
 * Tools §AG Stream 4 — internet speed test (#60).
 *
 * REAL measurement only, never invented numbers:
 * - Downloads timed chunks from https://speed.cloudflare.com/__down?bytes=N
 *   (Cloudflare's free public speed-test endpoint — no key, no account).
 *   The endpoint is named in the result and in docs/TOOLS-100-s4.md.
 * - A failed / timed-out download is reported as a failure, never replaced
 *   with a guessed speed.
 * - Measuring against the local chat server (127.0.0.1) would measure
 *   loopback, not internet speed — it is deliberately NOT used.
 *
 * `fetchFn` is injectable so tests can run without a network.
 */

import { speedMbps, type SpeedSample } from './logic';

export const SPEED_TEST_ENDPOINT = 'https://speed.cloudflare.com/__down';
export const SPEED_TEST_SIZES = [250_000, 1_000_000, 5_000_000] as const;
export const SPEED_TEST_TIMEOUT_MS = 15_000;

export interface SpeedTestResult {
  ok: boolean;
  downloadMbps: number | null;
  endpoint: string;
  samples: SpeedSample[];
  error?: string;
}

/** Measure download speed. Returns { ok:false } with an honest error when the network fails — never a number. */
export async function runSpeedTest(fetchFn: typeof fetch = fetch): Promise<SpeedTestResult> {
  const samples: SpeedSample[] = [];
  for (const size of SPEED_TEST_SIZES) {
    const started = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SPEED_TEST_TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetchFn(`${SPEED_TEST_ENDPOINT}?bytes=${size}`, { signal: controller.signal, cache: 'no-store' });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) {
        return { ok: false, downloadMbps: null, endpoint: SPEED_TEST_ENDPOINT, samples, error: `Speed-test endpoint answered HTTP ${res.status} — no speed could be measured.` };
      }
      const buf = await res.arrayBuffer();
      samples.push({ bytes: buf.byteLength, ms: Date.now() - started });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'network error';
      // Honest error: a failed download from the speed-test service is
      // the app/service failing to reach its endpoint — it must never
      // be blamed on the user's connection. A blocked/failed fetch
      // says nothing about the user's internet.
      return { ok: false, downloadMbps: null, endpoint: SPEED_TEST_ENDPOINT, samples, error: `Speed test failed (${reason}) — the speed-test service (${SPEED_TEST_ENDPOINT}) could not be reached from this app, so no speed could be measured. This does not mean your internet is down.` };
    }
  }
  const mbps = speedMbps(samples);
  if (mbps === null) {
    return { ok: false, downloadMbps: null, endpoint: SPEED_TEST_ENDPOINT, samples, error: 'The downloads completed but no usable timing was recorded — no speed could be measured.' };
  }
  return { ok: true, downloadMbps: mbps, endpoint: SPEED_TEST_ENDPOINT, samples };
}
