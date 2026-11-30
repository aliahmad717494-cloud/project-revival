// @ts-nocheck
/** PDF Splitter (#76) — pdf-lib (MIT), on-device. Page ranges like 1-3,5. */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, downloadBlob, readFileAsArrayBuffer, useToolGate, type SectionProps } from './ToolsKit';
import { parsePageRanges } from '../../modules/actions/tools-s5-core';
import { pdfPageCount, splitPdfBytes } from '../../modules/tools-s5-pdf';

export function PdfSplitterPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_pdf_splitter', baseUrl, csrfToken, fetchFn);
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<number | null>(null);
  const [ranges, setRanges] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function onFile(f: File | undefined) {
    setError(''); setDone(''); setPages(null);
    if (!f) return;
    try {
      setPages(await pdfPageCount(new Uint8Array(await readFileAsArrayBuffer(f))));
      setFile(f);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read that PDF.'); }
  }

  async function onSplit() {
    if (!file || pages === null) { setError('Choose a PDF first.'); return; }
    let wanted: number[];
    try {
      wanted = parsePageRanges(ranges, pages);
    } catch (e) { setError(e instanceof Error ? e.message : 'Bad page ranges.'); return; }
    if (!await gate.reserveUse()) return;
    setError('');
    try {
      const bytes = await splitPdfBytes(new Uint8Array(await readFileAsArrayBuffer(file)), wanted);
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), 'split.pdf');
      setDone(`Split out ${wanted.length} page(s) (${wanted.join(', ')}) into a new PDF. Downloaded as split.pdf.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not split that PDF.'); }
  }

  return (
    <section aria-label="PDF Splitter">
      <h3>PDF Splitter</h3>
      <LimitNote text="Splits a PDF on your device — nothing is uploaded. Out-of-range pages are rejected, never silently dropped." />
      <GateNotice gate={gate} />
      <label>PDF <input type="file" accept="application/pdf" onChange={(e) => void onFile(e.target.files?.[0])} /></label>
      {pages !== null && <p>Pages: {pages}</p>}
      <label>Pages to keep (e.g. 1-3,5) <input type="text" value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="1-3,5" /></label>
      <button type="button" onClick={() => void onSplit()} disabled={!file}>Split &amp; download</button>
      {error && <p role="alert">{error}</p>}
      {done && <p>{done}</p>}
    </section>
  );
}
