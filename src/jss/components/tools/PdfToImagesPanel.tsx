// @ts-nocheck
/** PDF to Images (#74) — pdf.js (Apache-2.0) renders each page to PNG, on-device. */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, downloadBlob, readFileAsArrayBuffer, useToolGate, type SectionProps } from './ToolsKit';
import { pdfPageCount } from '../../modules/tools-s5-pdf';

export function PdfToImagesPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_pdf_to_images', baseUrl, csrfToken, fetchFn);
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [working, setWorking] = useState(false);

  async function onFile(f: File | undefined) {
    setError(''); setDone(''); setPages(null);
    if (!f) return;
    try {
      const bytes = new Uint8Array(await readFileAsArrayBuffer(f));
      setPages(await pdfPageCount(bytes));
      setFile(f);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read that PDF.'); }
  }

  async function onConvert() {
    if (!file) { setError('Choose a PDF first.'); return; }
    if (!await gate.reserveUse()) return;
    setError(''); setWorking(true);
    try {
      const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      GlobalWorkerOptions.workerSrc = worker.default;
      const bytes = new Uint8Array(await readFileAsArrayBuffer(file));
      const pdf = await getDocument({ data: bytes }).promise;
      let made = 0;
      for (let n = 1; n <= pdf.numPages; n += 1) {
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas is unavailable in this browser.');
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render page ' + n))), 'image/png');
        });
        downloadBlob(blob, `${file.name.replace(/\.pdf$/i, '')}-page-${n}.png`);
        made += 1;
      }
      setDone(`Rendered ${made} page(s) as PNG images. Each page downloaded separately.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not render that PDF. Encrypted PDFs are not supported.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <section aria-label="PDF to Images">
      <h3>PDF to Images</h3>
      <LimitNote text="Renders each PDF page as a PNG on your device — nothing is uploaded. Encrypted / password-protected PDFs are refused. Very large PDFs may be slow on low-end devices." />
      <GateNotice gate={gate} />
      <label>PDF <input type="file" accept="application/pdf" onChange={(e) => void onFile(e.target.files?.[0])} /></label>
      {pages !== null && <p>Pages: {pages}</p>}
      <button type="button" onClick={() => void onConvert()} disabled={!file || working}>{working ? 'Rendering…' : 'Render pages & download'}</button>
      {error && <p role="alert">{error}</p>}
      {done && <p>{done}</p>}
    </section>
  );
}
