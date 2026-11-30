// @ts-nocheck
/**
 * Tools §AG Stream 5 — PDF work, all on-device with pdf-lib 1.17.1 (MIT).
 *
 * No file is uploaded anywhere. Encrypted / password-protected PDFs
 * are refused with an honest error (pdf-lib cannot open them without
 * the password, and this app never asks for one).
 *
 * Compressor honesty (binding): `compressPdfBytes` only re-saves the
 * document with object streams — it does NOT recompress embedded
 * images, so savings are usually small. Callers must show the
 * before/after sizes and say so; see PdfCompressorPanel.
 */
import type { PDFDocument } from 'pdf-lib';

/** PERFORMANCE v2 (29 Nov 2026): pdf-lib loads only when a PDF tool
 *  actually runs — the static import used to pull the whole ~933 kB
 *  vendor-pdf chunk into the first-open graph via the S5 panels.
 *  Every function below is async and unchanged in signature, errors
 *  and output; only the import moved inside the function body. The
 *  `import type` above keeps the `PDFDocument` type annotations working
 *  (types are erased at build, so it adds nothing to the bundle). */
async function loadPdfLib() {
  return import('pdf-lib');
}

function isEncryptedError(e: unknown): boolean {
  return e instanceof Error && /encrypted/i.test(e.message);
}

export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  const { PDFDocument } = await loadPdfLib();
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (e) {
    if (isEncryptedError(e)) throw new Error('This PDF is encrypted / password-protected and cannot be opened here.');
    throw new Error('This file is not a readable PDF.');
  }
  return doc.getPageCount();
}

export async function imagesToPdfBytes(images: { bytes: Uint8Array; mime: string; name: string }[]): Promise<Uint8Array> {
  if (images.length === 0) throw new Error('Choose at least one image.');
  const { PDFDocument } = await loadPdfLib();
  const doc = await PDFDocument.create();
  for (const img of images) {
    let embedded;
    if (img.mime === 'image/jpeg' || img.mime === 'image/jpg') {
      embedded = await doc.embedJpg(img.bytes);
    } else if (img.mime === 'image/png') {
      embedded = await doc.embedPng(img.bytes);
    } else {
      throw new Error(`"${img.name}" is ${img.mime || 'an unsupported type'} — only JPEG and PNG images can go into a PDF here.`);
    }
    const page = doc.addPage([embedded.width, embedded.height]);
    page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
  }
  return doc.save();
}

export async function mergePdfBytes(pdfs: { bytes: Uint8Array; name: string }[]): Promise<{ bytes: Uint8Array; pages: number }> {
  if (pdfs.length < 2) throw new Error('Choose at least two PDFs to merge.');
  const { PDFDocument } = await loadPdfLib();
  const out = await PDFDocument.create();
  let pages = 0;
  for (const p of pdfs) {
    let src: PDFDocument;
    try {
      src = await PDFDocument.load(p.bytes);
    } catch (e) {
      if (isEncryptedError(e)) throw new Error(`"${p.name}" is encrypted / password-protected and cannot be merged here.`);
      throw new Error(`"${p.name}" is not a readable PDF.`);
    }
    const copied = await out.copyPages(src, src.getPageIndices());
    for (const page of copied) out.addPage(page);
    pages += copied.length;
  }
  return { bytes: await out.save(), pages };
}

export async function splitPdfBytes(bytes: Uint8Array, pages1Based: number[]): Promise<Uint8Array> {
  if (pages1Based.length === 0) throw new Error('Choose at least one page.');
  const { PDFDocument } = await loadPdfLib();
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes);
  } catch (e) {
    if (isEncryptedError(e)) throw new Error('This PDF is encrypted / password-protected and cannot be split here.');
    throw new Error('This file is not a readable PDF.');
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, pages1Based.map((n) => n - 1));
  for (const page of copied) out.addPage(page);
  return out.save();
}

export async function compressPdfBytes(bytes: Uint8Array): Promise<{ bytes: Uint8Array; before: number; after: number }> {
  const { PDFDocument } = await loadPdfLib();
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes);
  } catch (e) {
    if (isEncryptedError(e)) throw new Error('This PDF is encrypted / password-protected and cannot be compressed here.');
    throw new Error('This file is not a readable PDF.');
  }
  const out = await src.save({ useObjectStreams: true });
  return { bytes: out, before: bytes.length, after: out.length };
}
