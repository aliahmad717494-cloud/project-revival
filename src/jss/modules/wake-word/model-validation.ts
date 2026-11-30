// @ts-nocheck
/**
 * Model validation status (Stream F) — per model file: present,
 * expected SHA-256 vs `model-checksums.ts`, and ONNX signature probe
 * result. Three facts, kept separate:
 *
 *   - `expectedSha256` is the manifest hash (measured 14–15 Nov 2026).
 *     This module does NOT hash the file in the browser — the Admin
 *     "probe" checks the file FETCHES and classifies its real ONNX
 *     signature; a hash comparison of the fetched bytes would need the
 *     bytes in memory and is not done here, so the UI must say
 *     "hash not re-checked in browser" rather than claiming a match.
 *   - `signature` is the live probe result (`probeModelFormat`):
 *     'heed' / 'openwakeword' / 'livekit' / 'unknown', or null when
 *     the file could not be fetched / classified.
 *   - `status` is the verdict: 'verified' (keyword file whose
 *     signature matches the format its phrase needs), 'mismatch'
 *     (fetched, classified, but the wrong format), 'present'
 *     (fetched but not a keyword model — core pipeline files have no
 *     keyword signature to match, so they are reported present, not
 *     verified), 'not-fetched' (probe could not classify it).
 *
 * The probe function is injectable so tests can stub it without a
 * server or ONNX Runtime; Admin passes the real `probeModelFormat`.
 */
import { MODEL_BASE_URL, probeModelFormat, type ModelFormat } from './model-registry';
import { MODEL_FILES, modelFileInfo } from './model-checksums';

export type ModelValidationStatus = 'verified' | 'mismatch' | 'present' | 'not-fetched';

export interface ModelValidationResult {
  file: string;
  purpose: string;
  sizeBytes: number;
  expectedSha256: string;
  verifiedAgainstRelease: boolean;
  /** Live ONNX signature probe result, or null when unclassifiable. */
  signature: ModelFormat | null;
  status: ModelValidationStatus;
  detail: string;
}

export type ModelProbeFn = (modelUrl: string) => Promise<ModelFormat | null>;

/** Expected keyword format per file (core pipeline files have none). */
export const EXPECTED_KEYWORD_FORMAT: Readonly<Record<string, ModelFormat>> = {
  'hey_ali/wake.onnx': 'heed',
  'hey_ali/wake.int8.onnx': 'heed',
  'hey_jarvis_v0.1.onnx': 'openwakeword',
};

/** The real probe: fetch + classify by ONNX signature. */
export async function realModelProbe(modelUrl: string): Promise<ModelFormat | null> {
  return probeModelFormat(modelUrl);
}

export async function validateModelFiles(probe: ModelProbeFn = realModelProbe): Promise<ModelValidationResult[]> {
  const results: ModelValidationResult[] = [];
  for (const info of MODEL_FILES) {
    const expected = EXPECTED_KEYWORD_FORMAT[info.file];
    let signature: ModelFormat | null = null;
    try {
      signature = await probe(`${MODEL_BASE_URL}/${info.file}`);
    } catch {
      signature = null;
    }
    let status: ModelValidationStatus;
    let detail: string;
    if (signature === null) {
      status = 'not-fetched';
      detail = 'Could not be fetched and classified on this server (offline, no server, or ONNX load failed). The manifest hash below is the measured value, not a fresh browser check.';
    } else if (expected) {
      if (signature === expected) {
        status = 'verified';
        detail = `ONNX signature probe: ${signature} — matches the format this phrase needs. Manifest SHA-256 below is the measured value (not re-hashed in the browser).${info.file.endsWith('wake.int8.onnx') ? ' INT8 mobile export — never loaded in the browser.' : ''}`;
      } else {
        status = 'mismatch';
        detail = `ONNX signature probe: ${signature} — expected ${expected}. This file cannot run as the model for its phrase; the engine refuses it.`;
      }
    } else {
      status = 'present';
      detail = `Fetched and classified as ${signature} — a shared pipeline file, not a keyword model, so there is no keyword format to match. Reported present, not verified.`;
    }
    results.push({
      file: info.file,
      purpose: info.purpose,
      sizeBytes: info.sizeBytes,
      expectedSha256: info.sha256,
      verifiedAgainstRelease: info.verifiedAgainstRelease,
      signature,
      status,
      detail,
    });
  }
  return results;
}

/** Manifest lookup for one file (no probe) — used by Admin before probing. */
export function manifestModelInfo(file: string): ReturnType<typeof modelFileInfo> {
  return modelFileInfo(file);
}
