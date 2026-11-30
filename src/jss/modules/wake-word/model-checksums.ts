// @ts-nocheck
/**
 * Wake-word model file inventory — REAL values only.
 *
 * Every hash/size below was verified against the files actually in
 * `public/models/` (`sha256sum public/models/*.onnx public/models/hey_ali/*`,
 * 14–15 Nov 2026) and matches `public/models/MODELS.md` and
 * `public/models/hey_ali/MODELS.md`. The three release files match the
 * official openWakeWord v0.5.1 release checksums; `silero_vad.onnx` has
 * NO published checksum, so its hash is the observed hash of the
 * downloaded file — flagged here as `verifiedAgainstRelease: false`.
 * `hey_ali/wake.onnx` is Ali's own Heed export (no publisher checksum
 * exists for it), so it is likewise flagged `verifiedAgainstRelease:
 * false` — its hash is the observed hash of the uploaded file.
 * Never invent a hash: if a file is added, add its real measured values.
 */

export type ModelFileKind = 'core' | 'keyword';

export interface ModelFileInfo {
  file: string;
  kind: ModelFileKind;
  sizeBytes: number;
  sha256: string;
  /** True only when the hash was matched against a publisher checksum. */
  verifiedAgainstRelease: boolean;
  licence: string;
  /** What the file is for. */
  purpose: string;
}

/** Model set version (openWakeWord release the files came from, plus the Heed export). */
export const MODEL_VERSION = 'openWakeWord v0.5.1 + Heed (hey ali)';

/** Date the model files were downloaded into this project (per MODELS.md). */
export const MODEL_LAST_UPDATE = '15 Nov 2026';

export const MODEL_FILES: readonly ModelFileInfo[] = [
  {
    file: 'melspectrogram.onnx',
    kind: 'core',
    sizeBytes: 1087958,
    sha256: 'ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f',
    verifiedAgainstRelease: true,
    licence: 'openWakeWord (see MODELS.md — shared-model licence ambiguous, resolve before commercial use)',
    purpose: 'Mel-spectrogram feature extraction (shared pipeline stage)',
  },
  {
    file: 'embedding_model.onnx',
    kind: 'core',
    sizeBytes: 1326578,
    sha256: '70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f',
    verifiedAgainstRelease: true,
    licence: 'openWakeWord (see MODELS.md — shared-model licence ambiguous, resolve before commercial use)',
    purpose: 'Audio embedding (shared pipeline stage)',
  },
  {
    file: 'silero_vad.onnx',
    kind: 'core',
    sizeBytes: 1807522,
    sha256: 'a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28',
    verifiedAgainstRelease: false,
    licence: 'Silero VAD (see openWakeWord repository for terms)',
    purpose: 'Voice activity detection gate (optional VAD stage)',
  },
  {
    file: 'hey_jarvis_v0.1.onnx',
    kind: 'keyword',
    sizeBytes: 1271370,
    sha256: '94a13cfe60075b132f6a472e7e462e8123ee70861bc3fb58434a73712ee0d2cb',
    verifiedAgainstRelease: true,
    licence: 'CC BY-NC-SA 4.0 — non-commercial, prototype-only',
    purpose: 'Keyword model for the phrase “Hey Jarvis” — the only openWakeWord phrase detectable hands-free in this build',
  },
  {
    file: 'hey_ali/wake.onnx',
    kind: 'keyword',
    sizeBytes: 45160,
    sha256: 'af0daca58ac190752fa1c12bb12602ffbf304d531c350ad05f4369d8d1375809',
    verifiedAgainstRelease: false,
    licence: 'Ali’s own model — Heed export (heed_export_version 1), no third-party licence; see public/models/hey_ali/MODELS.md',
    purpose: 'Keyword model for the phrase “Hey Ali” (Heed export, threshold 0.75) — runs only in the Heed engine, never in openWakeWord',
  },
  {
    file: 'hey_ali/wake.int8.onnx',
    kind: 'keyword',
    sizeBytes: 24255,
    sha256: 'dacb5e613bd88df9e31bbc8dfc1a7989d87319b4db1205746677dd819fb74819',
    verifiedAgainstRelease: false,
    licence: 'Ali’s own model — Heed export (heed_export_version 1), no third-party licence; see public/models/hey_ali/MODELS.md',
    purpose: 'INT8-quantized export of the “Hey Ali” model — mobile-only, never loaded in the browser',
  },
];

export function modelFileInfo(file: string): ModelFileInfo | undefined {
  return MODEL_FILES.find((m) => m.file === file);
}

/** Short display form of a SHA-256 (`abcdef12…34567890`). */
export function shortHash(sha256: string): string {
  return `${sha256.slice(0, 8)}…${sha256.slice(-8)}`;
}
