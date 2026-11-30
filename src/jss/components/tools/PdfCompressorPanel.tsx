// @ts-nocheck
/**
 * PDF Compressor (#77) — HONESTLY LIMITED, and the panel says so.
 * pdf-lib re-save only removes structural overhead; it does NOT
 * recompress embedded images, so savings are usually small (often
 * 0–5%). The panel always shows before/after sizes.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, downloadBlob, fmtSize, readFileAsArrayBuffer, useToolGate, type SectionProps } from './ToolsKit';
import { compressPdfBytes } from '../../modules/tools-s5-pdf';

export function PdfCompressorPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_pdf_compressor', baseUrl, csrfToken, fetchFn);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function onCompress() {
    if (!file) { setError('Choose a PDF first.'); return; }
    if (!await gate.reserveUse()) return;
    setError('');
    try {
      const { bytes, before, after } = await compressPdfBytes(new Uint8Array(await readFileAsArrayBuffer(file)));
      const saved = before - after;
      const pct = before > 0 ? Math.round((saved / before) * 100) : 0;
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), 'compressed.pdf');
      setDone(`Before: ${fmtSize(before)} — after: ${fmtSize(after)} — saved ${fmtSize(Math.max(0, saved))} (${pct}%). Honest note: this only removes structural overhead; embedded images are not recompressed, so big savings are not expected.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not compress that PDF.'); }
  }

  return (
    <section aria-label="PDF Compressor">
      <h3>PDF Compressor</h3>
      <LimitNote text="Limited compression, stated honestly: this only re-saves the PDF to remove structural overhead. It does NOT recompress embedded images, so savings are usually small. The result always shows before and after sizes." />
      <GateNotice gate={gate} />
      <label>PDF <input type="file" accept="application/pdf" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(''); setDone(''); }} /></label>
      {file && <p>{file.name} — {fmtSize(file.size)}</p>}
      <button type="button" onClick={() => void onCompress()} disabled={!file}>Compress &amp; download</button>
      {error && <p role="alert">{error}</p>}
      {done && <p>{done}</p>}
    </section>
  );
}
