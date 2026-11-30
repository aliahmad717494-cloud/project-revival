// @ts-nocheck
/**
 * Tools §AG Stream 4 — QR tools panel: #44 QR scanner, #45 QR generator,
 * #59 Wi-Fi QR sharing.
 *
 * - Scanner: html5-qrcode (Apache-2.0), camera permission required.
 * - Generator: qrcode (MIT), local only.
 * - Wi-Fi QR: standard WIFI:T:... payload rendered with the generator.
 * Every use reserves one Free-plan use first (server, local fallback).
 */
import { useRef, useState } from 'react';
import type { SectionProps } from '../_shared/SectionKit';
import { toolByKey, buildWifiQrPayload, type WifiAuth } from '../../modules/tools-s4/logic';
import { generateQrDataUrl, classifyScannedQr, createQrScanner } from '../../modules/tools-s4/qr';
import { ToolCard, ToolError, useToolGate } from './s4-shared';

export function QrToolsPanel(props: SectionProps) {
  const { gateMessage, gateBusy, reserve } = useToolGate(props);
  const [qrText, setQrText] = useState('');
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [ssid, setSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [wifiAuth, setWifiAuth] = useState<WifiAuth>('WPA');
  const [wifiQrUrl, setWifiQrUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scannerRef = useRef<Awaited<ReturnType<typeof createQrScanner>> | null>(null);

  async function makeQr() {
    setError(null);
    if (!(await reserve('tool_qr_generator'))) return;
    try {
      setQrUrl(await generateQrDataUrl(qrText));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'QR generation failed.');
    }
  }

  async function startScan() {
    setError(null);
    setScanResult(null);
    if (!(await reserve('tool_qr_scanner'))) return;
    try {
      const scanner = await createQrScanner('s4-qr-reader');
      scannerRef.current = scanner;
      setScanning(true);
      await scanner.start(
        (text) => {
          const c = classifyScannedQr(text);
          setScanResult(c.isWifi ? `Wi-Fi QR code: ${c.rawText}` : c.isUrl ? `Link: ${c.rawText}` : c.rawText);
          void stopScan();
        },
        () => undefined,
      );
    } catch (e) {
      setScanning(false);
      setError(e instanceof Error ? e.message : 'Could not start the camera. Check camera permission.');
    }
  }

  async function stopScan() {
    setScanning(false);
    const s = scannerRef.current;
    scannerRef.current = null;
    if (s) {
      await s.stop();
      s.clear();
    }
  }

  async function makeWifiQr() {
    setError(null);
    if (!(await reserve('tool_wifi_qr'))) return;
    try {
      const payload = buildWifiQrPayload(ssid, wifiPass, wifiAuth);
      setWifiQrUrl(await generateQrDataUrl(payload));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Wi-Fi QR failed.');
    }
  }

  return (
    <div>
      <h2>QR Tools</h2>
      <ToolError message={gateMessage ?? error} />
      <ToolCard title="#44 · QR Code Scanner" limit={toolByKey('qr_scanner')?.limit ?? ''}>
        <div id="s4-qr-reader" style={{ width: '100%', maxWidth: 320 }} />
        {scanning ? (
          <button className="btn" onClick={() => void stopScan()}>Stop scanning</button>
        ) : (
          <button className="btn" disabled={gateBusy} onClick={() => void startScan()}>Start camera scan</button>
        )}
        {scanResult && <p>Scanned: {scanResult}</p>}
      </ToolCard>
      <ToolCard title="#45 · QR Code Generator" limit={toolByKey('qr_generator')?.limit ?? ''}>
        <input
          aria-label="Text for QR code"
          value={qrText}
          onChange={(e) => setQrText(e.target.value)}
          placeholder="Type text or a link…"
          style={{ width: '100%', marginBottom: 8 }}
        />
        <button className="btn" disabled={gateBusy} onClick={() => void makeQr()}>Generate QR code</button>
        {qrUrl && (
          <p>
            <img src={qrUrl} alt="Generated QR code" width={256} height={256} />
            <br />
            <a href={qrUrl} download="qr-code.png">Download PNG</a>
          </p>
        )}
      </ToolCard>
      <ToolCard title="#59 · Wi-Fi QR Sharing" limit={toolByKey('wifi_qr')?.limit ?? ''}>
        <input aria-label="Wi-Fi network name" value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="Network name (SSID)" style={{ width: '100%', marginBottom: 8 }} />
        <input aria-label="Wi-Fi password" type="password" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} placeholder="Password" style={{ width: '100%', marginBottom: 8 }} />
        <label>
          Security{' '}
          <select value={wifiAuth} onChange={(e) => setWifiAuth(e.target.value as WifiAuth)}>
            <option value="WPA">WPA/WPA2</option>
            <option value="WEP">WEP</option>
            <option value="nopass">Open (no password)</option>
          </select>
        </label>{' '}
        <button className="btn" disabled={gateBusy} onClick={() => void makeWifiQr()}>Make Wi-Fi QR code</button>
        {wifiQrUrl && (
          <p>
            <img src={wifiQrUrl} alt="Wi-Fi QR code" width={256} height={256} />
            <br />
            <a href={wifiQrUrl} download="wifi-qr.png">Download PNG</a>
          </p>
        )}
        <p><small>Your password is used only to build this QR code on your device — it is never stored or sent.</small></p>
      </ToolCard>
    </div>
  );
}
