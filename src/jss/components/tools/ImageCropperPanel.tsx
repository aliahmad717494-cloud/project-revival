// @ts-nocheck
/** Image Cropper (#72) — client-side canvas crop. Nothing is uploaded. */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, cropImageBlob, downloadBlob, loadImageFile, useToolGate, type SectionProps } from './ToolsKit';
import { clampCrop } from '../../modules/actions/tools-s5-core';

export function ImageCropperPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_image_cropper', baseUrl, csrfToken, fetchFn);
  const [file, setFile] = useState<File | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [x, setX] = useState('0');
  const [y, setY] = useState('0');
  const [w, setW] = useState('');
  const [h, setH] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function onFile(f: File | undefined) {
    setError(''); setDone('');
    if (!f) return;
    try {
      const loaded = await loadImageFile(f);
      setFile(f); setDims({ w: loaded.width, h: loaded.height });
      setW(String(loaded.width)); setH(String(loaded.height)); setX('0'); setY('0');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read that image.'); }
  }

  async function onCrop() {
    if (!file || !dims) { setError('Choose an image first.'); return; }
    let rect;
    try {
      rect = clampCrop(dims.w, dims.h, Number(x), Number(y), Number(w), Number(h));
    } catch (e) { setError(e instanceof Error ? e.message : 'Bad crop area.'); return; }
    if (!await gate.reserveUse()) return;
    setError('');
    try {
      const blob = await cropImageBlob(file, rect.x, rect.y, rect.width, rect.height);
      downloadBlob(blob, `cropped-${rect.width}x${rect.height}.png`);
      setDone(`Cropped to ${rect.width}×${rect.height} from (${rect.x}, ${rect.y})${rect.clamped ? ' — the area was clamped to the image edges.' : ''} Downloaded as PNG.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Crop failed.'); }
  }

  return (
    <section aria-label="Image Cropper">
      <h3>Image Cropper</h3>
      <LimitNote text="Crops on your device — nothing is uploaded. The crop rectangle is clamped to the image edges; there is no content-aware fill." />
      <GateNotice gate={gate} />
      <label>Image <input type="file" accept="image/*" onChange={(e) => void onFile(e.target.files?.[0])} /></label>
      {dims && <p>Original: {dims.w}×{dims.h}</p>}
      <label>X <input type="number" min={0} value={x} onChange={(e) => setX(e.target.value)} /></label>
      <label>Y <input type="number" min={0} value={y} onChange={(e) => setY(e.target.value)} /></label>
      <label>Width <input type="number" min={1} value={w} onChange={(e) => setW(e.target.value)} /></label>
      <label>Height <input type="number" min={1} value={h} onChange={(e) => setH(e.target.value)} /></label>
      <button type="button" onClick={() => void onCrop()} disabled={!file}>Crop &amp; download</button>
      {error && <p role="alert">{error}</p>}
      {done && <p>{done}</p>}
    </section>
  );
}
