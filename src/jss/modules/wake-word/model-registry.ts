// @ts-nocheck
/**
 * Wake-word model registry — the honest answer to "can this phrase actually
 * be detected hands-free in THIS build?"
 *
 * Two sources of truth, in order:
 *  1. `BUNDLED_MODEL_FILES` — the manifest of keyword-model files verified
 *     present in `public/models/` (see `public/models/MODELS.md` for the
 *     SHA-256 verification). This is what the UI (`phraseSupport`) reports.
 *     It must be updated by hand when a model file is added or removed —
 *     it NEVER lists a file that is not in the folder.
 *  2. `resolveModelLive()` — before the engine starts, the adapter probes
 *     the server for the expected model file (HEAD request) and then
 *     CLASSIFIES it by its real ONNX signature (a throwaway
 *     `ort.InferenceSession.create` reading `inputNames` /
 *     `inputMetadata[0].shape` / `outputNames`, plus the `wake.json`
 *     sidecar where one exists). The file's NAME never decides its
 *     format on its own — see the classification table in
 *     `classifyModelSignature`. If a new model file appears in
 *     `public/models/` after this build, the engine picks it up on the
 *     next start, even before the manifest line is added. If a file is
 *     missing (HTTP 404) the adapter refuses to start instead of falling
 *     back.
 *
 * NEVER silently fall back to another phrase: if the configured phrase has
 * no model, the adapter refuses with a `needs-model` error — it does not
 * detect "Hey Jarvis" (or anything else) in its place. And NEVER silently
 * hand a model to the wrong engine: a Heed model is refused by the
 * openWakeWord adapter and a LiveKit 2.x model is refused by both the
 * openWakeWord and the Heed adapters (each adapter enforces its own shape
 * at load time too — the registry is the first gate, not the only one).
 */

import type * as ort from 'onnxruntime-web';

export type ModelStatus = 'available' | 'needs_training' | 'not_configured' | 'needs_livekit_client';

/**
 * Which engine a model file actually belongs to, decided by its signature.
 * - 'heed' — Heed export (`mel` [?, 40, 101] in, `logit` out).
 * - 'openwakeword' — openWakeWord v0.5.1 keyword head ([1, window, 96] in).
 * - 'livekit' — LiveKit WakeWord 2.x single-file classifier (raw-audio
 *   input, or any unrecognised signature in a file named `hey_ali.onnx`
 *   — the legacy fallback explanation, never a primary rule).
 * - 'unknown' — unrecognised signature under any other name: refused,
 *   never silently treated as available.
 */
export type ModelFormat = 'heed' | 'openwakeword' | 'livekit' | 'unknown';

export interface ModelResolution {
  /** Normalised phrase (lowercase, single spaces). */
  phrase: string;
  status: ModelStatus;
  /** Engine the resolved model belongs to (see `ModelFormat`). */
  format: ModelFormat;
  /** Expected model file for this phrase, or null when no model exists for it. */
  modelFile: string | null;
  /** Plain-language explanation shown in Admin / the app. */
  explanation: string;
}

/** Base URL the browser fetches models from — Vite serves `public/` at `/`. */
export const MODEL_BASE_URL = '/models';

/** Core openWakeWord pipeline models (not keyword models). */
export const CORE_MODEL_FILES = ['melspectrogram.onnx', 'embedding_model.onnx', 'silero_vad.onnx'] as const;

/**
 * Keyword-model files VERIFIED present in `public/models/` in this checkout.
 * Update this list only when a file is actually added to (or removed from)
 * that folder — see public/models/MODELS.md. `hey_ali/wake.onnx` is the
 * Heed export for "Hey Ali" (under `public/models/hey_ali/` — the upstream
 * folder name, NOT renamed to `hey_ali.onnx`, so it can never be confused
 * with the historical LiveKit 2.x file of that name).
 * `hey_ali/wake.int8.onnx` is the INT8 mobile export of the same model:
 * it is bundled (and therefore listed here so the manifest stays honest)
 * but it is never loaded in the browser — see MODEL_FILE_FOR_PHRASE.
 */
export const BUNDLED_MODEL_FILES: ReadonlySet<string> = new Set(['hey_jarvis_v0.1.onnx', 'hey_ali/wake.onnx', 'hey_ali/wake.int8.onnx']);

/**
 * Expected model file for a phrase. Pre-trained upstream models map to their
 * official v0.5.1 release file; "hey ali" maps to the bundled Heed export
 * (`hey_ali/wake.onnx`). A mapping is NOT availability — availability is
 * decided by `BUNDLED_MODEL_FILES` / the live probe.
 */
export const MODEL_FILE_FOR_PHRASE: Readonly<Record<string, string>> = {
  'hey jarvis': 'hey_jarvis_v0.1.onnx',
  alexa: 'alexa_v0.1.onnx',
  'hey mycroft': 'hey_mycroft_v0.1.onnx',
  'hey rhasspy': 'hey_rhasspy_v0.1.onnx',
  timer: 'timer_v0.1.onnx',
  weather: 'weather_v0.1.onnx',
  /** Ali's own Heed export, bundled under public/models/hey_ali/. */
  'hey ali': 'hey_ali/wake.onnx',
};

export function normalizePhrase(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, ' ');
}

/* ------------------------------------------------------------------ */
/* Signature-based classification                                      */
/*                                                                     */
/* Classification table (implemented in `classifyModelSignature`):     */
/*                                                                     */
/*   input `mel`, shape [?, 40, 101], output `logit`                  */
/*     → 'heed' (sidecar `wake.json`, when fetchable, must agree:      */
/*       heed_export_version 1 and n_mels 40 corroborate; a sidecar    */
/*       that contradicts the signature blocks the 'heed' verdict)     */
/*   input shape [1, window, 96] (window numeric; input/output names   */
/*     vary — real hey_jarvis is `x.1` → `53`)                        */
/*     → 'openwakeword'                                                */
/*   input shape [1, N] with N >= 8000 (raw-audio single-file          */
/*     classifier — the LiveKit WakeWord 2.x shape, whose own           */
/*     encoders take raw audio, unlike mel-based Heed and               */
/*     embedding-based openWakeWord)                                    */
/*     → 'livekit'                                                     */
/*   anything else in a file named `hey_ali.onnx`                      */
/*     → 'livekit' (legacy fallback explanation ONLY — never a         */
/*       primary rule; the name alone never makes a model available)   */
/*   anything else, any other name                                     */
/*     → 'unknown' (refuse — never silently available)                 */
/* ------------------------------------------------------------------ */

/** The ONNX signature a classifier reads: first input + first output. */
export interface ModelSignature {
  inputNames: string[];
  /** Shape of the first input, or null when the runtime reports none. */
  inputShape: ReadonlyArray<number | string | null | undefined> | null;
  outputNames: string[];
  /**
   * Parsed `wake.json` sidecar, when one was fetchable next to the model.
   * Only `heed_export_version` and `n_mels` are consulted.
   */
  sidecar?: { heed_export_version?: unknown; n_mels?: unknown } | null;
}

function isHeedShape(sig: ModelSignature): boolean {
  if (sig.inputNames[0] !== 'mel' || sig.outputNames[0] !== 'logit') return false;
  const s = sig.inputShape;
  if (!s || s.length !== 3) return false;
  // Batch dim may be numeric (1) or symbolic ('batch'); mels and frames are fixed.
  if (s[1] !== 40 || s[2] !== 101) return false;
  // Sidecar corroboration: a fetchable wake.json that disagrees with the
  // Heed export (wrong version / wrong mel count) blocks the verdict.
  const side = sig.sidecar;
  if (side && typeof side === 'object') {
    if (side.heed_export_version !== undefined && side.heed_export_version !== 1) return false;
    if (side.n_mels !== undefined && side.n_mels !== 40) return false;
  }
  return true;
}

function isOpenWakeWordShape(sig: ModelSignature): boolean {
  const s = sig.inputShape;
  if (!s || s.length !== 3) return false;
  return s[0] === 1 && typeof s[1] === 'number' && Number.isFinite(s[1]) && s[1] >= 1 && s[2] === 96;
}

function isLiveKitShape(sig: ModelSignature): boolean {
  const s = sig.inputShape;
  if (!s || s.length !== 2) return false;
  // Raw-audio single-file classifier: [1, samples] with at least half a
  // second of 16 kHz audio. Neither Heed ([?, 40, 101]) nor openWakeWord
  // ([1, window, 96]) looks like this.
  return s[0] === 1 && typeof s[1] === 'number' && Number.isFinite(s[1]) && s[1] >= 8000;
}

/**
 * Classify a model file from its real ONNX signature. `fileName` is only
 * the basename (or full relative path) of the file the signature came
 * from; it feeds exactly one rule — the legacy `hey_ali.onnx` fallback —
 * and never makes a model available on its own.
 */
export function classifyModelSignature(sig: ModelSignature, fileName?: string): ModelFormat {
  if (isHeedShape(sig)) return 'heed';
  if (isOpenWakeWordShape(sig)) return 'openwakeword';
  if (isLiveKitShape(sig)) return 'livekit';
  const base = (fileName ?? '').split('/').pop();
  if (base === 'hey_ali.onnx') return 'livekit';
  return 'unknown';
}

/**
 * Throwaway probe: load a model file just long enough to read its
 * signature, then let the session go (onnxruntime-web has no public
 * dispose in this version; the session is dropped and GC'd). Returns
 * null when the file cannot be fetched or loaded — the caller then falls
 * back to the manifest instead of failing the start.
 */
export async function probeModelFormat(modelUrl: string, fetchImpl?: FetchFn): Promise<ModelFormat | null> {
  const doFetch: FetchFn | undefined = fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!doFetch) return null;
  try {
    const res = await doFetch(modelUrl, { method: 'GET' });
    if (!res.ok) return null;
    // §AL Stream 2 — faster loading: the ONNX runtime is imported
    // lazily here (only when a live probe actually runs), never at
    // module evaluation. The `ort` import above is type-only.
    const ort = await import('onnxruntime-web');
    let session: ort.InferenceSession;
    const opts: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'] };
    if (typeof res.arrayBuffer === 'function') {
      const bytes = await res.arrayBuffer();
      session = await ort.InferenceSession.create(bytes, opts);
    } else {
      // Stub fetch without arrayBuffer (unit tests): let ORT fetch the URL.
      session = await ort.InferenceSession.create(modelUrl, opts);
    }
    const meta = session.inputMetadata?.find((m) => m.name === session.inputNames[0]) ?? session.inputMetadata?.[0];
    const sidecar = await readWakeJsonSidecar(modelUrl, doFetch);
    return classifyModelSignature(
      {
        inputNames: [...session.inputNames],
        inputShape: meta?.isTensor && Array.isArray(meta.shape) ? [...meta.shape] : null,
        outputNames: [...session.outputNames],
        sidecar,
      },
      modelUrl,
    );
  } catch {
    return null;
  }
}

/**
 * Best-effort `wake.json` sidecar read (sibling of the model URL).
 * Returns null when there is no sidecar, it cannot be fetched, or it
 * does not parse — a missing sidecar never blocks classification; only
 * a sidecar that fetches AND contradicts the signature does (see
 * `isHeedShape`).
 */
async function readWakeJsonSidecar(
  modelUrl: string,
  doFetch: FetchFn,
): Promise<{ heed_export_version?: unknown; n_mels?: unknown } | null> {
  try {
    const sidecarUrl = modelUrl.replace(/[^/]+$/, 'wake.json');
    if (sidecarUrl === modelUrl) return null;
    const res = await doFetch(sidecarUrl, { method: 'GET' });
    if (!res.ok || typeof res.json !== 'function') return null;
    const raw = (await res.json()) as Record<string, unknown>;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    return { heed_export_version: raw.heed_export_version, n_mels: raw.n_mels };
  } catch {
    return null;
  }
}

/** Sync resolution from the manifest — used by the UI. */
export function resolveModel(phrase: string): ModelResolution {
  const p = normalizePhrase(phrase);
  const modelFile = MODEL_FILE_FOR_PHRASE[p] ?? null;

  if (!modelFile) {
    return {
      phrase: p,
      status: 'needs_training',
      format: 'unknown',
      modelFile: null,
      explanation: `“${phrase}” has no pre-trained openWakeWord model anywhere — it is not one of the phrases openWakeWord ships. It will only work hands-free after a custom model is trained with the openWakeWord training pipeline. Until then it works for tap-to-talk commands, but it will not wake the agent.`,
    };
  }

  if (BUNDLED_MODEL_FILES.has(modelFile)) {
    if (p === 'hey ali') {
      return {
        phrase: p,
        status: 'available',
        format: 'heed',
        modelFile,
        explanation: `“${phrase}” has its Heed model bundled in this build (${modelFile}, threshold 0.75), so it can be detected hands-free with the Heed provider when wake-word listening is on. This is Ali's own Heed export — it takes log-mel features, not raw audio — and it cannot run in the openWakeWord engine, so the provider must be Heed.`,
      };
    }
    const licenceNote =
      modelFile === 'hey_jarvis_v0.1.onnx'
        ? ' The model is CC BY-NC-SA 4.0 (non-commercial, prototype-only).'
        : '';
    return {
      phrase: p,
      status: 'available',
      format: 'openwakeword',
      modelFile,
      explanation: `“${phrase}” has its model bundled in this build (${modelFile}), so it can be detected hands-free when wake-word listening is on.${licenceNote}`,
    };
  }

  if (p === 'hey ali') {
    return {
      phrase: p,
      status: 'needs_training',
      format: 'unknown',
      modelFile,
      explanation: `“${phrase}” has no model yet — the Heed export (${modelFile}) is not in this build. Export one with the free, open-source heed CLI (see public/models/hey_ali/MODELS.md) and place it in public/models/hey_ali/; until that file exists, the phrase works for tap-to-talk commands but will not wake the agent hands-free. The engine will never silently listen for a different phrase instead.`,
    };
  }

  return {
    phrase: p,
    status: 'not_configured',
    format: 'openwakeword',
    modelFile,
    explanation: `“${phrase}” is a pre-trained openWakeWord phrase, but its model file (${modelFile}) is not bundled in this build — only “Hey Jarvis” is. Download ${modelFile} from the official openWakeWord v0.5.1 release into public/models/ (and verify its SHA-256) to enable it. No training is needed for this phrase.`,
  };
}

/**
 * Fetch used by the live probe. It must be able to return the model bytes
 * (`arrayBuffer`) and, for a Heed sidecar, parsed JSON (`json`) — the
 * signature probe needs the bytes, not just a HEAD status. Stubs in unit
 * tests may omit both; the probe then falls back to letting ONNX Runtime
 * fetch the URL itself, and a missing sidecar is simply skipped.
 */
type FetchFn = (
  url: string,
  init?: { method?: string },
) => Promise<{ ok: boolean; status: number; arrayBuffer?: () => Promise<ArrayBuffer>; json?: () => Promise<unknown> }>;

/**
 * Live resolution: probes the server for the expected model file and
 * classifies it by signature. A file that appears in `public/models/`
 * after this build is picked up automatically. A 404 downgrades the
 * answer instead of letting a stale manifest claim the model is there.
 * A failed probe (offline, unit tests, no server) falls back to the
 * manifest. A present file whose signature is not recognised is never
 * reported available — it is reported `not_configured` with the reason,
 * and the adapters refuse it at load time with a format error.
 */
export async function resolveModelLive(phrase: string, fetchImpl?: FetchFn): Promise<ModelResolution> {
  const sync = resolveModel(phrase);
  if (!sync.modelFile) return sync;
  const doFetch: FetchFn | undefined = fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!doFetch) return sync;
  try {
    const res = await doFetch(`${MODEL_BASE_URL}/${sync.modelFile}`, { method: 'HEAD' });
    if (res.ok) {
      const format = await probeModelFormat(`${MODEL_BASE_URL}/${sync.modelFile}`, doFetch);
      if (format === 'heed') {
        return {
          ...sync,
          status: 'available',
          format: 'heed',
          explanation: `“${phrase}” has its Heed model available in this build (${sync.modelFile}, threshold 0.75), verified by its ONNX signature (mel [?, 40, 101] → logit), so it can be detected hands-free with the Heed provider when wake-word listening is on.`,
        };
      }
      if (format === 'openwakeword') {
        return {
          ...sync,
          status: 'available',
          format: 'openwakeword',
          explanation: `“${phrase}” has its model available in this build (${sync.modelFile}), verified by its ONNX signature ([1, window, 96] keyword head), so it can be detected hands-free when wake-word listening is on.`,
        };
      }
      if (format === 'livekit') {
        return {
          ...sync,
          status: 'needs_livekit_client',
          format: 'livekit',
          explanation: `Model file ${sync.modelFile} is present, but its signature is a LiveKit WakeWord 2.x model and neither the openWakeWord nor the Heed runtime in this build can run it. Hands-free “Hey Ali” needs the @livekit/wakeword client migration first (see docs/AUDIT-MASTER.md). Tap-to-talk still works.`,
        };
      }
      if (format === 'unknown') {
        return {
          ...sync,
          status: 'not_configured',
          format: 'unknown',
          explanation: `Model file ${sync.modelFile} is present, but its ONNX signature is not recognised as a Heed model (mel [?, 40, 101] → logit) or an openWakeWord keyword head ([1, window, 96]) — so no engine in this build can run it. The engine cannot start for “${phrase}”. Tap-to-talk still works.`,
        };
      }
      // Probe could not classify (offline / no server in tests) — the manifest is the truth.
      return sync;
    }
    if (res.status === 404) {
      return {
        ...sync,
        status: sync.status === 'needs_training' ? 'needs_training' : 'not_configured',
        format: sync.format,
        explanation: `Model file ${sync.modelFile} is expected for “${phrase}” but could not be fetched (HTTP 404) — the engine cannot start for this phrase. ${sync.explanation}`,
      };
    }
    return sync;
  } catch {
    // Probe failed (offline / no server in tests) — the manifest is the truth.
    return sync;
  }
}
