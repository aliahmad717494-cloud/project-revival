// @ts-nocheck
/**
 * Tools §AG Stream 5 — shared client kit for the Tools panels.
 *
 * Everything here runs on the device: files are read with FileReader /
 * canvas / pdf-lib / pdf.js / Tesseract.js and never uploaded anywhere
 * except the network tools, which POST to the local server
 * (/api/v1/tools-s5/*) because the browser cannot do DNS/TCP itself.
 *
 * Free-plan gate (client side): before a tool does its work the panel
 * calls POST /api/v1/tools-s5/use { feature } — the server reserves
 * one use atomically (10/day for Free users, admin-settable; paid /
 * unassigned / admin users pass through uncounted). A 429 shows the
 * server's limit message. The tool_* keys are registered in
 * free-plan-limits.js (§AG merge, 20 Nov 2026); gatePending: true
 * now only answers for an unregistered key, and the panel says so
 * instead of claiming a limit is enforced.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { authHeaders, readBody, type SectionProps } from '../_shared/SectionKit';
import { formatBytes } from '../../modules/actions/tools-s5-core';
import {
  featureVisibilityMessage, fetchVisibleFeaturesSnapshot, resolveFeatureVisibility,
} from './s3-shared';

export type { SectionProps };
export { authHeaders, readBody };

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    r.readAsArrayBuffer(file);
  });
}

export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    r.readAsDataURL(file);
  });
}

export interface LoadedImage {
  img: HTMLImageElement;
  width: number;
  height: number;
}

export function loadImageFile(file: File): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (!img.naturalWidth || !img.naturalHeight) {
        reject(new Error(`"${file.name}" is not a readable image.`));
        return;
      }
      resolve({ img, width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`"${file.name}" is not a readable image.`));
    };
    img.src = url;
  });
}

function canvasBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not produce the image — the browser canvas is unavailable.'))), type, quality);
  });
}

/** Resize with canvas. Throws honestly when the canvas is unavailable (e.g. jsdom). */
export async function resizeImageBlob(file: File, width: number, height: number, type = 'image/png'): Promise<Blob> {
  const { img } = await loadImageFile(file);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.drawImage(img, 0, 0, width, height);
  return canvasBlob(canvas, type);
}

/** Crop with canvas; rect must already be clamped (clampCrop in tools-s5-core). */
export async function cropImageBlob(file: File, x: number, y: number, w: number, h: number): Promise<Blob> {
  const { img } = await loadImageFile(file);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  return canvasBlob(canvas, 'image/png');
}

export interface ToolGate {
  /** null = not loaded yet; true = this use is limited (Free user). */
  isFree: boolean | null;
  used: number | null;
  limit: number | null;
  gatePending: boolean;
  gateError: string;
  /** D2: true when the admin switched this tool off / it is not on the user's plan. */
  visibilityBlocked: boolean;
  /** Honest "disabled by admin" message when visibilityBlocked (null otherwise). */
  visibilityMessage: string | null;
  /** Reserve one use on the server. Returns false (and sets gateError) when the limit is hit. */
  reserveUse: () => Promise<boolean>;
}

export function useToolGate(
  gateKey: string,
  baseUrl = getApiBaseUrl(),
  csrfToken?: string | null,
  fetchFn?: typeof fetch,
): ToolGate {
  const doFetch = fetchFn ?? globalThis.fetch;
  const [isFree, setIsFree] = useState<boolean | null>(null);
  const [used, setUsed] = useState<number | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [gatePending, setGatePending] = useState(false);
  const [gateError, setGateError] = useState('');
  // D2 (item 1): visibility verdict from GET /api/v1/features/visible
  // (shared fetch, 60 s TTL). A failed fetch never blocks — the
  // server remains the enforcement point for server-backed tools.
  const [visibilityMessage, setVisibilityMessage] = useState<string | null>(null);
  const visibilityFetchedRef = useRef(false);

  useEffect(() => {
    if (visibilityFetchedRef.current) return;
    visibilityFetchedRef.current = true;
    let cancelled = false;
    void fetchVisibleFeaturesSnapshot(doFetch, baseUrl).then((snapshot) => {
      if (cancelled || !snapshot) return;
      const check = resolveFeatureVisibility(gateKey, snapshot);
      if (check.blocked) setVisibilityMessage(featureVisibilityMessage(labelForGateKey(gateKey)));
    });
    return () => { cancelled = true; };
  }, [baseUrl, doFetch, gateKey]);

  const reserveUse = useCallback(async (): Promise<boolean> => {
    setGateError('');
    // Visibility blocks first: a hidden tool never runs and never
    // burns a Free-plan use.
    if (visibilityMessage) {
      setGateError(visibilityMessage);
      return false;
    }
    try {
      const res = await doFetch(`${baseUrl}/tools-s5/use`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ feature: gateKey }),
      });
      const body = await readBody(res);
      if (res.status === 429) {
        setGateError(typeof body?.error?.message === 'string' ? body.error.message : 'Daily limit for this tool is reached (Free plan).');
        return false;
      }
      if (!res.ok) {
        // The server route is not mounted yet (coordinator step) — do
        // not block the local tool, but say so honestly.
        setGatePending(true);
        return true;
      }
      if (body?.gatePending === true) setGatePending(true);
      if (typeof body?.used === 'number') setUsed(body.used);
      if (typeof body?.limit === 'number') setLimit(body.limit);
      if (typeof body?.isFreePlanUser === 'boolean') setIsFree(body.isFreePlanUser);
      return true;
    } catch {
      // Backend down: local file tools still work on-device; the use
      // simply is not counted. Honest, not blocking.
      setGatePending(true);
      return true;
    }
  }, [baseUrl, csrfToken, doFetch, gateKey, visibilityMessage]);

  return { isFree, used, limit, gatePending, gateError, visibilityBlocked: visibilityMessage !== null, visibilityMessage, reserveUse };
}

/** Readable label for a tool_* gate key ("tool_image_resizer" → "Image resizer"). */
export function labelForGateKey(gateKey: string): string {
  const words = gateKey.replace(/^tool_/, '').split('_').filter(Boolean);
  if (words.length === 0) return gateKey;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export function GateNotice({ gate }: { gate: ToolGate }): React.ReactElement | null {
  if (gate.visibilityBlocked && gate.visibilityMessage) {
    return <p data-testid="feature-disabled-notice" role="alert">{gate.visibilityMessage}</p>;
  }
  if (gate.gateError) return <p role="alert">{gate.gateError}</p>;
  if (gate.gatePending) {
    return <p>Note: the Free-plan daily limit for this tool is not enforced yet.</p>;
  }
  if (gate.isFree && gate.used !== null && gate.limit !== null) {
    return <p>Free plan: {gate.used} of {gate.limit} uses today for this tool.</p>;
  }
  return null;
}

export function LimitNote({ text }: { text: string }): React.ReactElement {
  return <p>{text}</p>;
}

export function fmtSize(n: number): string {
  return formatBytes(n);
}
