// @ts-nocheck
/**
 * Tools §AG Stream 4 — extra smart panel: #56 document scanner,
 * #57 image compressor, #58 file size converter, #60 internet speed test.
 * (#59 Wi-Fi QR lives in QrToolsPanel.)
 *
 * - Scanner: camera capture + manual crop note + PDF via pdf-lib. No edge
 *   detection, no perspective AI, no OCR — the panel says so.
 * - Compressor: canvas re-encode with real before/after byte sizes.
 * - Speed test: real timed downloads from https://speed.cloudflare.com
 *   (free, no key). Failure is reported, never replaced with a number.
 */
import { useRef, useState } from 'react';
import type { SectionProps } from '../_shared/SectionKit';
import {
  toolByKey,
  convertFileSize,
  formatFileSize,
  FILE_SIZE_UNITS,
  type FileSizeUnit,
} from '../../modules/tools-s4/logic';
import { compressImage, openDocumentCamera } from '../../modules/tools-s4/media';
import { scannedPagesToPdf } from '../../modules/tools-s4/pdf';
import { runSpeedTest, SPEED_TEST_ENDPOINT } from '../../modules/tools-s4/speed-test';
import { ToolCard, ToolError, useToolGate } from './s4-shared';

export function SmartToolsPanel(props: SectionProps) {
  const { gateMessage, gateBusy, reserve } = useToolGate(props);
  const [error, setError] = useState<string | null>(null);

  // #56 document scanner
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraRef = useRef<Awaited<ReturnType<typeof openDocumentCamera>> | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [pages, setPages] = useState<string[]>([]);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  async function toggleCamera() {
    if (cameraOn) {
      cameraRef.current?.stop();
      cameraRef.current = null;
      setCameraOn(false);
      return;
    }
    setError(null);
    if (!(await reserve('tool_document_scanner'))) return;
    try {
      if (!videoRef.current) {
        setError('Camera preview is not ready — try again.');
        return;
      }
      cameraRef.current = await openDocumentCamera(videoRef.current);
      setCameraOn(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the camera — check camera permission.');
    }
  }
  function capturePage() {
    try {
      const shot = cameraRef.current?.capture();
      if (shot) setPages((p) => [...p, shot]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Capture failed.');
    }
  }
  async function buildPdf() {
    setError(null);
    if (!(await reserve('tool_document_scanner'))) return;
    try {
      const bytes = await scannedPagesToPdf(pages.map((dataUrl) => ({ dataUrl })));
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      setPdfUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PDF creation failed.');
    }
  }

  // #57 image compressor
  const [compressResult, setCompressResult] = useState<{ url: string; originalBytes: number; compressedBytes: number; width: number; height: number } | null>(null);
  const [quality, setQuality] = useState('0.8');
  async function onCompressFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!(await reserve('tool_image_compressor'))) return;
    try {
      const r = await compressImage(file, { quality: Number(quality), format: 'jpeg' });
      setCompressResult({ url: r.dataUrl, originalBytes: r.originalBytes, compressedBytes: r.compressedBytes, width: r.width, height: r.height });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Compression failed.');
    }
  }

  // #58 file size converter
  const [sizeValue, setSizeValue] = useState('1024');
  const [sizeFrom, setSizeFrom] = useState<FileSizeUnit>('MB');
  const [sizeTo, setSizeTo] = useState<FileSizeUnit>('KB');
  const [sizeBase, setSizeBase] = useState<1000 | 1024>(1000);
  const [sizeResult, setSizeResult] = useState<string | null>(null);
  function convertSize() {
    setError(null);
    void reserve('tool_file_size_converter').then((allowed) => {
      if (!allowed) return;
      try {
        const v = convertFileSize(Number(sizeValue), sizeFrom, sizeTo, sizeBase);
        setSizeResult(`${sizeValue} ${sizeFrom} = ${v} ${sizeTo} (${sizeBase === 1000 ? 'decimal, 1 KB = 1000 B' : 'binary, 1 KiB = 1024 B'})`);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Conversion failed.');
      }
    });
  }

  // #60 speed test
  const [speed, setSpeed] = useState<number | null>(null);
  const [speedNote, setSpeedNote] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  async function testSpeed() {
    setError(null);
    setSpeed(null);
    setSpeedNote(null);
    if (!(await reserve('tool_speed_test'))) return;
    setTesting(true);
    try {
      const res = await runSpeedTest(props.fetchFn);
      if (res.ok) {
        setSpeed(res.downloadMbps);
        setSpeedNote(`Measured against ${res.endpoint} (free Cloudflare endpoint, no key). ${res.samples.length} downloads timed.`);
      } else {
        setSpeedNote(res.error ?? 'Speed test failed.');
      }
    } finally {
      setTesting(false);
    }
  }

  return (
    <div>
      <h2>Extra Smart Tools</h2>
      <ToolError message={gateMessage ?? error} />
      <ToolCard title="#56 · Document Scanner" limit={toolByKey('document_scanner')?.limit ?? ''}>
        <video ref={videoRef} playsInline muted style={{ width: '100%', maxWidth: 360, display: cameraOn ? 'block' : 'none', background: '#000' }} />
        <button className="btn" disabled={gateBusy} onClick={() => void toggleCamera()}>
          {cameraOn ? 'Close camera' : 'Open camera'}
        </button>{' '}
        {cameraOn && <button className="btn" onClick={capturePage}>Capture page</button>}
        <p>Captured pages: {pages.length} (crop is manual — frame the page in the camera; no automatic edge detection).</p>
        {pages.length > 0 && (
          <>
            <button className="btn" disabled={gateBusy} onClick={() => void buildPdf()}>Build PDF ({pages.length} page{pages.length === 1 ? '' : 's'})</button>{' '}
            <button className="btn" onClick={() => { setPages([]); setPdfUrl(null); }}>Clear pages</button>
          </>
        )}
        {pdfUrl && <p><a href={pdfUrl} download="scan.pdf">Download scanned PDF</a></p>}
      </ToolCard>
      <ToolCard title="#57 · Image Compressor" limit={toolByKey('image_compressor')?.limit ?? ''}>
        <input
          type="file"
          accept="image/*"
          aria-label="Image to compress"
          onChange={(e) => void onCompressFile(e.target.files?.[0])}
        />
        <label>
          {' '}Quality{' '}
          <input type="range" min={0.1} max={1} step={0.1} value={quality} onChange={(e) => setQuality(e.target.value)} />
          {' '}{quality}
        </label>
        {compressResult && (
          <p>
            {formatFileSize(compressResult.originalBytes)} → {formatFileSize(compressResult.compressedBytes)} ({compressResult.width}×{compressResult.height} px).{' '}
            <a href={compressResult.url} download="compressed.jpg">Download compressed image</a>
          </p>
        )}
      </ToolCard>
      <ToolCard title="#58 · File Size Converter" limit={toolByKey('file_size_converter')?.limit ?? ''}>
        <input aria-label="Size value" type="number" value={sizeValue} onChange={(e) => setSizeValue(e.target.value)} style={{ width: 100 }} />{' '}
        <select aria-label="From unit" value={sizeFrom} onChange={(e) => setSizeFrom(e.target.value as FileSizeUnit)}>
          {FILE_SIZE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        {' → '}
        <select aria-label="To unit" value={sizeTo} onChange={(e) => setSizeTo(e.target.value as FileSizeUnit)}>
          {FILE_SIZE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>{' '}
        <select aria-label="Base" value={String(sizeBase)} onChange={(e) => setSizeBase(Number(e.target.value) as 1000 | 1024)}>
          <option value="1000">Decimal (1000)</option>
          <option value="1024">Binary (1024)</option>
        </select>{' '}
        <button className="btn" disabled={gateBusy} onClick={convertSize}>Convert</button>
        {sizeResult && <p>{sizeResult}</p>}
      </ToolCard>
      <ToolCard title="#60 · Internet Speed Test" limit={toolByKey('speed_test')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy || testing} onClick={() => void testSpeed()}>
          {testing ? 'Measuring…' : 'Run speed test'}
        </button>
        {speed !== null && <p>Download: <strong>{speed} Mbps</strong></p>}
        {speedNote && <p><small>{speedNote}</small></p>}
        <p><small>Endpoint: {SPEED_TEST_ENDPOINT} — free, no key. If the test fails, it says so instead of showing a made-up number.</small></p>
      </ToolCard>
    </div>
  );
}
