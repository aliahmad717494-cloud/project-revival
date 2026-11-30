// @ts-nocheck
/**
 * Tools §AG Stream 4 — document scanner (#56) PDF output.
 *
 * `pdf-lib` 1.17.1 (MIT). Captured page images (JPEG/PNG data URLs from the
 * camera) become one PDF page each, in order. No edge detection, no
 * perspective correction, no OCR — the crop is manual in the panel and
 * this file documents that limit. Nothing is uploaded: the PDF is built
 * locally in memory.
 */

/** PERFORMANCE v2 (29 Nov 2026): pdf-lib loads only when a scan is actually
 *  exported to PDF — the static import used to pull the whole ~933 kB
 *  vendor-pdf chunk into the first-open graph via SmartToolsPanel. The
 *  function signature, errors and output are unchanged. */
async function loadPdfLib() {
  return import('pdf-lib');
}

export interface ScannedPage {
  /** JPEG or PNG data URL (from camera capture or file pick). */
  dataUrl: string;
  /** Optional rotation in degrees (0/90/180/270). */
  rotationDeg?: number;
}

/** Build a PDF from scanned pages. Throws on zero pages or an unreadable image — never an empty PDF. */
export async function scannedPagesToPdf(pages: readonly ScannedPage[]): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error('No scanned pages yet — capture a page first.');
  const { PDFDocument, degrees } = await loadPdfLib();
  const doc = await PDFDocument.create();
  for (const page of pages) {
    const image = page.dataUrl.startsWith('data:image/png')
      ? await doc.embedPng(page.dataUrl)
      : await doc.embedJpg(page.dataUrl);
    const pdfPage = doc.addPage([image.width, image.height]);
    pdfPage.drawImage(image, {
      x: 0,
      y: 0,
      width: image.width,
      height: image.height,
      rotate: page.rotationDeg ? degrees(page.rotationDeg) : undefined,
    });
  }
  return doc.save();
}

/** A4-sized page dimensions in points (used by the panel when it offers a fixed-size layout). */
export const A4_POINTS = { width: 595.28, height: 841.89 } as const;
