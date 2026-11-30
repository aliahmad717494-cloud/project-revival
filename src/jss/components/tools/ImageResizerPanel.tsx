// @ts-nocheck
/** Image Resizer (#71) — client-side canvas resize. Nothing is uploaded. */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, downloadBlob, loadImageFile, resizeImageBlob, useToolGate, type SectionProps } from './ToolsKit';
import { computeResize, formatBytes } from '../../modules/actions/tools-s5-core';

export function ImageResizerPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_image_resizer', baseUrl, csrfToken, fetchFn);
  const [file, setFile] = useState<File | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function onFile(f: File | undefined) {
    setError(''); setDone('');
    if (!f) return;
    try {
      const loaded = await loadImageFile(f);
      setFile(f); setDims({ w: loaded.width, h: loaded.height });
      setWidth(String(loaded.width)); setHeight('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read that image.'); }
  }

  async function onResize() {
    if (!file || !dims) { setError('Choose an image first.'); return; }
    const w = width.trim() ? Number(width) : null;
    const h = height.trim() ? Number(height) : null;
    let target;
    try {
      target = computeResize(dims.w, dims.h, w, h, false);
    } catch (e) { setError(e instanceof Error ? e.message : 'Bad size.'); return; }
    if (!await gate.reserveUse()) return;
    setError('');
    try {
      const blob = await resizeImageBlob(file, target.width, target.height);
      downloadBlob(blob, `resized-${target.width}x${target.height}.png`);
      setDone(`Resized ${dims.w}×${dims.h} → ${target.width}×${target.height} (${formatBytes(blob.size)}). Downloaded as PNG.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Resize failed.'); }
  }

  return (
    <section aria-label="Image Resizer">
      <h3>Image Resizer</h3>
      <LimitNote text="Resizes on your device — nothing is uploaded. Output is PNG. Upscaling is not done (it would only blur the image)." />
      <GateNotice gate={gate} />
      <label>Image <input type="file" accept="image/*" onChange={(e) => void onFile(e.target.files?.[0])} /></label>
      {dims && <p>Original: {dims.w}×{dims.h}</p>}
      <label>Width (px) <input type="number" min={1} value={width} onChange={(e) => setWidth(e.target.value)} placeholder="e.g. 800" /></label>
      <label>Height (px) <input type="number" min={1} value={height} onChange={(e) => setHeight(e.target.value)} placeholder="optional" /></label>
      <p>Give width, height, or both — the aspect ratio is kept.</p>
      <button type="button" onClick={() => void onResize()} disabled={!file}>Resize &amp; download</button>
      {error && <p role="alert">{error}</p>}
      {done && <p>{done}</p>}
    </section>
  );
}
