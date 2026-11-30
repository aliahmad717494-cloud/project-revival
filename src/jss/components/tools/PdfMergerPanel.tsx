// @ts-nocheck
/** PDF Merger (#75) — pdf-lib (MIT), on-device, in the order chosen. */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, downloadBlob, readFileAsArrayBuffer, useToolGate, type SectionProps } from './ToolsKit';
import { mergePdfBytes } from '../../modules/tools-s5-pdf';

export function PdfMergerPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_pdf_merger', baseUrl, csrfToken, fetchFn);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function onMerge() {
    if (files.length < 2) { setError('Choose at least two PDFs.'); return; }
    if (!await gate.reserveUse()) return;
    setError('');
    try {
      const pdfs = [];
      for (const f of files) pdfs.push({ bytes: new Uint8Array(await readFileAsArrayBuffer(f)), name: f.name });
      const { bytes, pages } = await mergePdfBytes(pdfs);
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), 'merged.pdf');
      setDone(`Merged ${files.length} PDFs into one ${pages}-page PDF. Downloaded as merged.pdf.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not merge those PDFs.'); }
  }

  return (
    <section aria-label="PDF Merger">
      <h3>PDF Merger</h3>
      <LimitNote text="Merges PDFs on your device in the order you pick them — nothing is uploaded. Encrypted PDFs are refused; forms and annotations may not survive the copy." />
      <GateNotice gate={gate} />
      <label>PDFs (in merge order) <input type="file" accept="application/pdf" multiple onChange={(e) => { setFiles([...(e.target.files ?? [])]); setError(''); setDone(''); }} /></label>
      {files.length > 0 && <ol>{files.map((f) => <li key={f.name}>{f.name}</li>)}</ol>}
      <button type="button" onClick={() => void onMerge()} disabled={files.length < 2}>Merge &amp; download</button>
      {error && <p role="alert">{error}</p>}
      {done && <p>{done}</p>}
    </section>
  );
}
