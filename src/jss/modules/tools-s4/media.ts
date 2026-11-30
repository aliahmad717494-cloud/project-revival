// @ts-nocheck
/**
 * Tools §AG Stream 4 — media helpers: sound level meter (#47), voice
 * recorder (#48), image compressor (#57), document-scanner capture (#56).
 *
 * All functions are honest about their limits (see logic.ts):
 * - Sound level is relative dBFS from the mic, NOT calibrated dB SPL.
 * - Voice recording uses MediaRecorder in the browser's format.
 * - Compression re-encodes through a canvas; real before/after byte sizes
 *   are returned so the UI shows measured savings, never estimates.
 */

import { rmsToDbfs } from './logic';

export interface SoundMeterHandle {
  stop: () => void;
}

/** Start a live sound-level meter. Calls onLevel(dbfs|null, meter0to100) ~4x/sec. Throws when mic access is denied — the panel reports it. */
export async function startSoundMeter(onLevel: (dbfs: number | null, meter: number) => void): Promise<SoundMeterHandle> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot access the microphone, so the sound meter is unavailable here.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('This browser has no Web Audio support, so the sound meter is unavailable here.');
  }
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    const dbfs = rmsToDbfs(rms);
    onLevel(dbfs, dbfs === null ? 0 : Math.max(0, Math.min(100, Math.round(((dbfs + 60) / 60) * 100))));
    window.setTimeout(tick, 250);
  };
  tick();
  return {
    stop() {
      stopped = true;
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
    },
  };
}

/** Check whether MediaRecorder exists in this browser (before showing record controls). */
export function isVoiceRecorderSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder === 'function';
}

export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
}

/** Record from the mic until `stop` is called. Returns the real blob + measured duration/size. */
export async function recordVoice(): Promise<{ stop: () => Promise<RecordingResult> }> {
  if (!isVoiceRecorderSupported()) {
    throw new Error('Voice recording is not supported in this browser.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e: BlobEvent) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const startedAt = Date.now();
  recorder.start(250);
  return {
    stop: () =>
      new Promise<RecordingResult>((resolve, reject) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          resolve({ blob, mimeType: blob.type, durationMs: Date.now() - startedAt, sizeBytes: blob.size });
        };
        recorder.onerror = () => reject(new Error('Recording failed.'));
        try {
          recorder.stop();
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Recording failed.'));
        }
      }),
  };
}

/* ------------------------------------------------------------------ */
/* #57 Image compressor — canvas re-encode, real sizes returned.       */
/* ------------------------------------------------------------------ */

export interface CompressOptions {
  /** Max width/height in px (aspect preserved). */
  maxDimension?: number;
  /** 0–1 JPEG/WebP quality. */
  quality?: number;
  /** Output format. PNG keeps transparency but rarely shrinks photos. */
  format?: 'jpeg' | 'webp' | 'png';
}

export interface CompressResult {
  blob: Blob;
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

export async function compressImage(file: Blob, opts: CompressOptions = {}): Promise<CompressResult> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.');
  const quality = opts.quality ?? 0.8;
  if (quality <= 0 || quality > 1) throw new Error('Quality must be between 0 and 1.');
  const bitmap = await createImageBitmap(file);
  try {
    const maxDim = opts.maxDimension ?? 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const mime = opts.format === 'png' ? 'image/png' : opts.format === 'webp' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed.'))), mime, quality);
    });
    return {
      blob,
      dataUrl: URL.createObjectURL(blob),
      originalBytes: file.size,
      compressedBytes: blob.size,
      width,
      height,
    };
  } finally {
    bitmap.close();
  }
}

/* ------------------------------------------------------------------ */
/* #56 Document scanner — capture a still frame from the camera.       */
/* ------------------------------------------------------------------ */

export interface CameraCaptureHandle {
  video: HTMLVideoElement;
  capture: () => string;
  stop: () => void;
}

/** Open the rear camera and return a handle the panel can capture stills from. The crop is manual — no edge AI. */
export async function openDocumentCamera(video: HTMLVideoElement): Promise<CameraCaptureHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot access the camera, so the document scanner is unavailable here.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  video.srcObject = stream;
  await video.play();
  return {
    video,
    capture: () => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is unavailable in this browser.');
      ctx.drawImage(video, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.92);
    },
    stop: () => {
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
  };
}
