// @ts-nocheck
/** Image to PDF (#73) — pdf-lib (MIT), on-device. JPEG/PNG only, one image per page. */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, downloadBlob, readFileAsArrayBuffer, useToolGate, type SectionProps } from './ToolsKit';
import { imagesToPdfBytes } from '../../modules/tools-s5-pdf';

export function ImageToPdfPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_image_to_pdf', baseUrl, csrfToken, fetchFn);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function onConvert() {
    if (files.length === 0) { setError('Choose at least one image.'); return; }
    if (!await gate.reserveUse()) return;
    setError('');
    try {
      const images = [];
      for (const f of files) {
        images.push({ bytes: new Uint8Array(await readFileAsArrayBuffer(f)), mime: f.type, name: f.name });
      }
      const bytes = await imagesToPdfBytes(images);
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), 'images.pdf');
      setDone(`Made a ${images.length}-page PDF from your images. Downloaded as images.pdf.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not make the PDF.'); }
  }

  return (
    <section aria-label="Image to PDF">
      <h3>Image to PDF</h3>
      <LimitNote text="Turns images into a PDF on your device — nothing is uploaded. JPEG and PNG only, one image per page. No OCR — use the Text Extractor to read text." />
      <GateNotice gate={gate} />
      <label>Images <input type="file" accept="image/jpeg,image/png" multiple onChange={(e) => { setFiles([...(e.target.files ?? [])]); setError(''); setDone(''); }} /></label>
      {files.length > 0 && <p>{files.length} image(s): {files.map((f) => f.name).join(', ')}</p>}
      <button type="button" onClick={() => void onConvert()} disabled={files.length === 0}>Make PDF &amp; download</button>
      {error && <p role="alert">{error}</p>}
      {done && <p>{done}</p>}
    </section>
  );
}
