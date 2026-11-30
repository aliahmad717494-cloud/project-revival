// @ts-nocheck
/**
 * QR Wi-Fi Password Reader (#90) — html5-qrcode (Apache-2.0) scans a
 * Wi-Fi QR from the camera or an image file, then parses the WIFI:
 * payload locally (parseWifiQr in tools-s5-core). Only reads a QR the
 * user scans — it never reads saved networks or passwords from the
 * device. A "make a QR" helper builds a WIFI: payload with qrcode
 * (MIT) for the user's own network.
 */
import { useRef, useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, useToolGate, type SectionProps } from './ToolsKit';
import { buildWifiQr, parseWifiQr, type WifiQr } from '../../modules/actions/tools-s5-core';

export function QrWifiPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  const gate = useToolGate('tool_qr_wifi', baseUrl, csrfToken, fetchFn);
  const [result, setResult] = useState<WifiQr | null>(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [genSsid, setGenSsid] = useState('');
  const [genPass, setGenPass] = useState('');
  const [genSec, setGenSec] = useState('WPA');
  const readerRef = useRef<HTMLDivElement>(null);

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (!await gate.reserveUse()) return;
    setError(''); setResult(null); setWorking(true);
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const qr = new Html5Qrcode('s5-qr-wifi-reader');
      const text = await qr.scanFile(f, true);
      setResult(parseWifiQr(text));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read a Wi-Fi QR code from that image. Try a clearer photo of the code.');
    } finally {
      setWorking(false);
    }
  }

  async function onCamera() {
    if (!await gate.reserveUse()) return;
    setError(''); setResult(null); setWorking(true);
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const qr = new Html5Qrcode('s5-qr-wifi-reader');
      await qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (text) => {
          void qr.stop();
          try {
            setResult(parseWifiQr(text));
          } catch (e) {
            setError(e instanceof Error ? e.message : 'That QR code is not a Wi-Fi QR code.');
          }
          setWorking(false);
        },
        () => { /* frame with no QR — ignore */ },
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Camera scan failed — check camera permission, or upload an image of the code instead.');
      setWorking(false);
    }
  }

  async function onMakeQr() {
    if (!genSsid.trim()) { setError('Give the network name to make a QR code.'); return; }
    setError('');
    try {
      const QRCode = (await import('qrcode')).default;
      const payload = buildWifiQr({ ssid: genSsid.trim(), security: genSec, password: genPass || null, hidden: false });
      setQrDataUrl(await QRCode.toDataURL(payload, { width: 256 }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the QR code.');
    }
  }

  return (
    <section aria-label="QR Wi-Fi Password Reader">
      <h3>QR Wi-Fi Password Reader</h3>
      <LimitNote text="Scans a Wi-Fi QR code you show it (camera or image) and reads the network name, security, and password from the code — on your device. It never reads saved networks or passwords from your device." />
      <GateNotice gate={gate} />
      <div id="s5-qr-wifi-reader" ref={readerRef} />
      <button type="button" onClick={() => void onCamera()} disabled={working}>{working ? 'Scanning…' : 'Scan with camera'}</button>
      <label>Or upload a QR image <input type="file" accept="image/*" onChange={(e) => void onFile(e.target.files?.[0])} /></label>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div>
          <p>Network: {result.ssid}</p>
          <p>Security: {result.security}</p>
          <p>Hidden network: {result.hidden ? 'yes' : 'no'}</p>
          {result.password !== null && (
            <p>Password: {showPassword ? result.password : '••••••••'} <button type="button" onClick={() => setShowPassword((s) => !s)}>{showPassword ? 'Hide' : 'Show'}</button> <button type="button" onClick={() => void navigator.clipboard?.writeText(result.password ?? '')}>Copy password</button></p>
          )}
          {result.password === null && <p>No password in this QR code.</p>}
        </div>
      )}
      <h4>Make a Wi-Fi QR code</h4>
      <label>Network name <input type="text" value={genSsid} onChange={(e) => setGenSsid(e.target.value)} placeholder="MyWiFi" /></label>
      <label>Security <select value={genSec} onChange={(e) => setGenSec(e.target.value)}><option value="WPA">WPA/WPA2</option><option value="WEP">WEP</option><option value="nopass">Open (no password)</option></select></label>
      <label>Password <input type="text" value={genPass} onChange={(e) => setGenPass(e.target.value)} /></label>
      <button type="button" onClick={() => void onMakeQr()}>Make QR code</button>
      {qrDataUrl && <img src={qrDataUrl} alt="Wi-Fi QR code" />}
    </section>
  );
}
