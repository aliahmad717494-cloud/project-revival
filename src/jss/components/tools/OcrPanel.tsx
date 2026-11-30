// @ts-nocheck
/**
 * Text Extractor / OCR (#78) — Tesseract.js 7 (Apache-2.0), on-device.
 * Ali explicitly ordered OCR for this round. English is built in;
 * Urdu needs its traineddata downloaded at first use and fails honestly
 * offline. Handwriting is unreliable — stated, not hidden. No image is
 * uploaded: Tesseract.js runs in the browser (worker + wasm).
 */
import { useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, useToolGate, type SectionProps } from './ToolsKit';

export function OcrPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_ocr', baseUrl, csrfToken, fetchFn);
  const [file, setFile] = useState<File | null>(null);
  const [lang, setLang] = useState('eng');
  const [text, setText] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  // The Tesseract worker runs in a separate thread: when its script
  // fails to load (e.g. the CDN worker file is blocked), the failure
  // surfaces as an uncaught worker error AND the recognize() promise
  // rejects with no useful message. Capture the worker error here so
  // the failure message can name the actual cause instead of guessing.
  const workerErrorRef = useRef('');
  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      const m = `${ev.message ?? ''} ${ev.filename ?? ''}`;
      if (/worker|tesseract|cdn\.jsdelivr|tessdata|importScripts/i.test(m)) workerErrorRef.current = m;
    };
    window.addEventListener('error', onErr);
    return () => window.removeEventListener('error', onErr);
  }, []);

  async function onExtract() {
    if (!file) { setError('Choose an image first.'); return; }
    if (!await gate.reserveUse()) return;
    setError(''); setText(''); setWorking(true);
    try {
      const Tesseract = await import('tesseract.js');
      const result = await Tesseract.recognize(file, lang, {
        logger: (m) => {
          if (m.status === 'recognizing text') setProgress(`Reading… ${Math.round((m.progress ?? 0) * 100)}%`);
          else if (m.status) setProgress(m.status);
        },
      });
      const out = (result?.data?.text ?? '').trim();
      setText(out);
      if (!out) setError('No text was found in this image. Try a clearer photo, or a printed (not handwritten) page.');
    } catch (e) {
      // Honest error: name the ACTUAL cause. The worker-load failure
      // (Tesseract.js worker / wasm / traineddata blocked or failed
      // to load — e.g. the CDN worker file is unreachable, which in
      // an offline sandbox is the browser's lack of egress) must be
      // named as a load failure WITHOUT ruling out connectivity:
      // the old text ("a problem in the app, not your photo or your
      // connection") misattributed an offline/CDN failure (Phase 3B,
      // 26 Nov 2026). A missing Urdu traineddata file must never be
      // blamed on the worker. The worker failure also arrives as an
      // uncaught worker error with no message on the rejected
      // promise — see workerErrorRef. Give that error event a brief
      // moment to arrive before classifying, or the message would
      // say "unknown reason" for a worker failure.
      await new Promise((r) => setTimeout(r, 300));
      const msg = e instanceof Error ? e.message : '';
      const workerMsg = workerErrorRef.current;
      if (/importScripts|worker|cdn\.jsdelivr|tessdata|NetworkError|Failed to fetch|Failed to execute|Script error|Loading chunk/i.test(msg) || /importScripts|worker|cdn\.jsdelivr|tessdata/i.test(workerMsg)) {
        setError('OCR could not start: the app could not load its text-reading worker or language data (the worker file was blocked or failed to load). Check your connection and try again — if it keeps failing, the app needs its text-reader files fixed.');
      } else if (lang !== 'eng' && /urd|traineddata|language|lang/i.test(msg)) {
        setError(`OCR failed: the ${lang === 'urd' ? 'Urdu' : 'English + Urdu'} language data could not be downloaded. English should still work — try English, or try again when the language data can load.`);
      } else {
        setError(msg ? `OCR failed: ${msg}` : 'OCR failed for an unknown reason — no text was read and nothing was guessed.');
      }
    } finally {
      setWorking(false); setProgress('');
    }
  }

  return (
    <section aria-label="Text Extractor">
      <h3>Text Extractor / OCR</h3>
      <LimitNote text="Reads text from an image on your device — nothing is uploaded. English works best; Urdu needs its language data downloaded at first use; handwriting is unreliable." />
      <GateNotice gate={gate} />
      <label>Image <input type="file" accept="image/*" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(''); setText(''); }} /></label>
      <label>Language <select value={lang} onChange={(e) => setLang(e.target.value)}>
        <option value="eng">English</option>
        <option value="urd">Urdu (downloads language data on first use)</option>
        <option value="eng+urd">English + Urdu</option>
      </select></label>
      <button type="button" onClick={() => void onExtract()} disabled={!file || working}>{working ? 'Reading…' : 'Extract text'}</button>
      {progress && <p>{progress}</p>}
      {error && <p role="alert">{error}</p>}
      {text && (
        <>
          <label>Extracted text <textarea readOnly value={text} rows={8} /></label>
          <button type="button" onClick={() => void navigator.clipboard?.writeText(text)}>Copy text</button>
        </>
      )}
    </section>
  );
}
