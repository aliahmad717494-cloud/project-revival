// @ts-nocheck
/**
 * Tools §AG Stream 5 — shared pure logic for tools #71–90.
 *
 * Categories: 9. Image, video & file (#71–80); 10. Internet & network (#81–90).
 * Audit (20 Nov 2026): NONE of #71–90 existed in the app before this
 * round — grep over src/, server/ and tests/ found no image/PDF/OCR/
 * video/network tool, only a NOT-BUILT `document-scan` seed in
 * server/lib/migrations/v26-feature-manager.js ("Tesseract.js needs a
 * new npm dependency … neither approved nor downloaded"). OCR is now
 * explicitly approved by Ali for this round, so that seed stays as-is
 * (the coordinator updates the Feature Manager seed) and the real
 * OCR tool is built here.
 *
 * REAL-ONLY (binding): every function here is pure and honest. Where
 * the platform cannot do something, the code says so — see
 * VIDEO_TOOLS_UNAVAILABLE (no compliant in-browser transcode exists:
 * ffmpeg.wasm is NOT MIT/Apache/BSD, so it is excluded) and
 * WIFI_SIGNAL_WEB_UNAVAILABLE (the web cannot read Wi-Fi signal).
 * Nothing here invents a value.
 *
 * No date/time logic here — all helpers are timezone-independent.
 * No imports from shared files (registry/parser/replies/free-plan
 * limits): this module must stay independently importable by the
 * coordinator's wiring pass.
 */

export type ToolCategory = 'image_video_file' | 'internet_network';

export interface ToolDef {
  /** 71..90 */
  num: number;
  id: string;
  /** Free-plan gate key. Registered by the coordinator in
   *  server/lib/free-plan-limits.js FREE_FEATURES (§AG merge,
   *  20 Nov 2026); the server gate counts uses (10/day default). */
  gateKey: string;
  name: string;
  category: ToolCategory;
  /** 'voice_and_panel' | 'panel_only' */
  surface: 'voice_and_panel' | 'panel_only';
  /** Short honest limit, shown in the panel and the doc. */
  honestLimit: string;
}

export const TOOLS_S5_DEFS: ToolDef[] = [
  { num: 71, id: 'image_resizer', gateKey: 'tool_image_resizer', name: 'Image Resizer', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'Client-side canvas resize. Output is PNG/JPEG/WebP only; no upscaling beyond the source without quality loss (warned, not blocked).' },
  { num: 72, id: 'image_cropper', gateKey: 'tool_image_cropper', name: 'Image Cropper', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'Client-side canvas crop. Crop rectangle is clamped to the image bounds; no content-aware fill.' },
  { num: 73, id: 'image_to_pdf', gateKey: 'tool_image_to_pdf', name: 'Image to PDF', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'pdf-lib (MIT). One image per page; JPEG/PNG only. No OCR — use the Text Extractor for that.' },
  { num: 74, id: 'pdf_to_images', gateKey: 'tool_pdf_to_images', name: 'PDF to Images', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'pdf.js (Apache-2.0) renders pages to PNG. Encrypted/password-protected PDFs are refused with an honest message; very large PDFs may be slow on low-end devices.' },
  { num: 75, id: 'pdf_merger', gateKey: 'tool_pdf_merger', name: 'PDF Merger', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'pdf-lib (MIT). Merges in the order chosen. Encrypted PDFs are refused; forms/annotations may not survive the copy.' },
  { num: 76, id: 'pdf_splitter', gateKey: 'tool_pdf_splitter', name: 'PDF Splitter', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'pdf-lib (MIT). Page ranges such as 1-3,5. Out-of-range pages are rejected, never silently dropped.' },
  { num: 77, id: 'pdf_compressor', gateKey: 'tool_pdf_compressor', name: 'PDF Compressor', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'LIMITED, stated honestly: pdf-lib re-save only removes structural overhead. It does NOT recompress embedded images, so savings are usually small (often 0–5%). The panel shows before/after sizes and says so.' },
  { num: 78, id: 'ocr', gateKey: 'tool_ocr', name: 'Text Extractor / OCR', category: 'image_video_file', surface: 'voice_and_panel', honestLimit: 'Tesseract.js 7 (Apache-2.0). English built in; Urdu needs its traineddata downloaded at first use and fails honestly offline. Handwriting is unreliable — stated, not hidden.' },
  { num: 79, id: 'video_to_mp3', gateKey: 'tool_video_to_mp3', name: 'Video to MP3', category: 'image_video_file', surface: 'panel_only', honestLimit: 'HONESTLY UNAVAILABLE: no MIT/Apache/BSD in-browser audio transcode exists (ffmpeg.wasm is excluded — not a compliant licence). The panel shows the video info it CAN read and explains why conversion is not offered. Never a fake download.' },
  { num: 80, id: 'video_trimmer', gateKey: 'tool_video_trimmer', name: 'Video Trimmer', category: 'image_video_file', surface: 'panel_only', honestLimit: 'HONESTLY UNAVAILABLE as a re-encode: same reason as #79. The panel offers honest in/out preview (playback range only, no new file) and explains the limit.' },
  { num: 81, id: 'ip_checker', gateKey: 'tool_ip_checker', name: 'IP Address Checker', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'Server-side: returns the IP the local server sees for the client (127.0.0.1 when running locally — labelled as such) plus classification of any IP/host you type. No geolocation is invented.' },
  { num: 82, id: 'dns_lookup', gateKey: 'tool_dns_lookup', name: 'DNS Lookup', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'Server-side Node dns. A/AAAA via lookup, MX/TXT/NS/CNAME via resolve. A failed lookup is reported as the real DNS error, never an invented record.' },
  { num: 83, id: 'domain_checker', gateKey: 'tool_domain_checker', name: 'Domain Checker', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'DNS-based only: resolves = almost certainly registered; NXDOMAIN = possibly available, NOT a guarantee (registry status is not checked — no WHOIS provider is wired). The panel says exactly that.' },
  { num: 84, id: 'website_status', gateKey: 'tool_website_status', name: 'Website Status Checker', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'Server-side fetch with a 10 s timeout. Reports the real HTTP status + time. A site that blocks bots may report an error even though it loads in a browser — the panel says so.' },
  { num: 85, id: 'ping_test', gateKey: 'tool_ping_test', name: 'Ping Test', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'TCP-connect timing, LABELLED as such — ICMP needs raw sockets the server does not have, so this is NOT an ICMP ping. Three attempts, median reported.' },
  { num: 86, id: 'wifi_signal', gateKey: 'tool_wifi_signal', name: 'Wi-Fi Signal Meter', category: 'internet_network', surface: 'panel_only', honestLimit: 'HONESTLY UNAVAILABLE on the web: browsers expose no Wi-Fi signal API. APK-only via a new WifiManager plugin file (JssWifiSignalPlugin.java); the web panel says so and shows the APK route.' },
  { num: 87, id: 'port_checker', gateKey: 'tool_port_checker', name: 'Port Checker', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'Server-side TCP connect with a 3 s timeout. Open / closed / timeout (filtered or host down — the panel does not guess which).' },
  { num: 88, id: 'http_headers', gateKey: 'tool_http_headers', name: 'HTTP Header Checker', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'Server-side fetch. Returns the real response headers. Redirects are followed and the final URL is shown.' },
  { num: 89, id: 'link_checker', gateKey: 'tool_link_checker', name: 'Link Checker', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'Server-side HEAD (GET fallback). Reports the real status per link; one link per check. A 403 from a bot-blocking site is reported as-is, not as "broken".' },
  { num: 90, id: 'qr_wifi', gateKey: 'tool_qr_wifi', name: 'QR Wi-Fi Password Reader', category: 'internet_network', surface: 'voice_and_panel', honestLimit: 'html5-qrcode (Apache-2.0) scans a Wi-Fi QR from camera or image file, then parses the WIFI: string locally. Only reads a QR the user scans — it never reads saved networks or passwords from the device.' },
];

export function toolDefById(id: string): ToolDef | undefined {
  return TOOLS_S5_DEFS.find((t) => t.id === id);
}

export function toolDefByGateKey(gateKey: string): ToolDef | undefined {
  return TOOLS_S5_DEFS.find((t) => t.gateKey === gateKey);
}

/** Why the video tools cannot convert — shared by panel + action + doc. */
export const VIDEO_TOOLS_UNAVAILABLE =
  'Video conversion is not available in this app: there is no free (MIT/Apache/BSD) in-browser video/audio transcoder — ffmpeg.wasm is excluded because its licence is not compliant — and the app has no server transcode farm. No fake converted file is offered.';

/** Why the web build cannot show Wi-Fi signal. */
export const WIFI_SIGNAL_WEB_UNAVAILABLE =
  'Wi-Fi signal cannot be read in the web app: browsers expose no Wi-Fi signal API. On Android (APK) it works through the WifiManager plugin (JssWifiSignalPlugin) once the APK is installed and location permission is granted.';

/** Format bytes as e.g. "1.2 MB". Never invents precision. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[u]}`;
}

/** Aspect-preserving resize. Returns the new dimensions; never upscales unless allowUpscale. */
export function computeResize(
  srcW: number,
  srcH: number,
  targetW?: number | null,
  targetH?: number | null,
  allowUpscale = false,
): { width: number; height: number; upscaled: boolean } {
  if (!Number.isFinite(srcW) || !Number.isFinite(srcH) || srcW <= 0 || srcH <= 0) {
    throw new Error('Source image dimensions are required.');
  }
  if (targetW == null && targetH == null) throw new Error('Give a target width or height.');
  if (targetW != null && (!Number.isFinite(targetW) || targetW <= 0)) throw new Error('Width must be a positive number.');
  if (targetH != null && (!Number.isFinite(targetH) || targetH <= 0)) throw new Error('Height must be a positive number.');
  let width: number;
  let height: number;
  if (targetW != null && targetH != null) {
    const scale = Math.min(targetW / srcW, targetH / srcH);
    width = Math.max(1, Math.round(srcW * scale));
    height = Math.max(1, Math.round(srcH * scale));
  } else if (targetW != null) {
    const scale = targetW / srcW;
    width = Math.round(targetW);
    height = Math.max(1, Math.round(srcH * scale));
  } else {
    const scale = (targetH as number) / srcH;
    height = Math.round(targetH as number);
    width = Math.max(1, Math.round(srcW * scale));
  }
  const upscaled = width > srcW || height > srcH;
  if (upscaled && !allowUpscale) {
    width = srcW;
    height = srcH;
  }
  return { width, height, upscaled: upscaled && allowUpscale };
}

/** Clamp a crop rectangle to the image bounds. Throws when nothing valid remains. */
export function clampCrop(
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  w: number,
  h: number,
): { x: number; y: number; width: number; height: number; clamped: boolean } {
  const cx = Math.max(0, Math.floor(x));
  const cy = Math.max(0, Math.floor(y));
  const cw = Math.min(Math.floor(w), srcW - cx);
  const ch = Math.min(Math.floor(h), srcH - cy);
  const clamped = cx !== x || cy !== y || cw !== w || ch !== h;
  if (cw <= 0 || ch <= 0) throw new Error('Crop area is outside the image — adjust x, y, width or height.');
  return { x: cx, y: cy, width: cw, height: ch, clamped };
}

/** Parse "1-3,5,8-9" into sorted unique 1-based page numbers. Throws on bad input. */
export function parsePageRanges(input: string, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount <= 0) throw new Error('Page count is required.');
  const raw = (input ?? '').trim();
  if (!raw) throw new Error('Give page ranges, e.g. 1-3,5.');
  const pages = new Set<number>();
  for (const part of raw.split(',')) {
    const p = part.trim();
    if (!p) throw new Error(`Empty part in page ranges "${input}".`);
    const m = p.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw new Error(`Cannot read page range "${p}" — use numbers like 1-3,5.`);
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    if (start < 1 || end < 1 || start > pageCount || end > pageCount || end < start) {
      throw new Error(`Page range "${p}" is outside this PDF (1–${pageCount}).`);
    }
    for (let n = start; n <= end; n += 1) pages.add(n);
  }
  return [...pages].sort((a, b) => a - b);
}

/** Hostname validation shared by the network tools (client + server mirror). */
export function validateHostname(host: string): string {
  const h = (host ?? '').trim().toLowerCase();
  if (!h) throw new Error('A hostname or IP address is required.');
  if (h.length > 253) throw new Error('Hostname is too long.');
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(h)) {
    const parts = h.split('.').map(Number);
    if (parts.some((n) => n > 255)) throw new Error(`"${host}" is not a valid IPv4 address.`);
    return h;
  }
  if (h.includes(':')) {
    // IPv6 literal (no brackets here — the server strips them).
    if (!/^[0-9a-f:]+$/.test(h) || !h.includes('::') && h.split(':').length !== 8) {
      // Loose check: let the resolver be the judge, but reject obvious junk.
      if (/[^0-9a-f:]/.test(h)) throw new Error(`"${host}" is not a valid hostname or IP address.`);
    }
    return h;
  }
  if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(h) && !/^(?!-)[a-z0-9-]+$/.test(h)) {
    throw new Error(`"${host}" is not a valid hostname or IP address.`);
  }
  return h;
}

export function validatePort(port: unknown): number {
  const n = typeof port === 'string' ? Number(port.trim()) : port;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error('Port must be a whole number from 1 to 65535.');
  }
  return n;
}

export function validateHttpUrl(raw: string): string {
  const u = (raw ?? '').trim();
  if (!u) throw new Error('A URL is required.');
  let parsed: URL;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : `https://${u}`);
  } catch {
    throw new Error(`"${raw}" is not a valid URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are checked.');
  }
  return parsed.toString();
}

/** Classify an IP address. Never guesses location. */
export function classifyIp(ip: string): { kind: 'ipv4' | 'ipv6' | 'unknown'; scope: 'private' | 'loopback' | 'link-local' | 'public' | 'unknown'; ip: string } {
  const v = (ip ?? '').trim();
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(v)) {
    const [a, b] = v.split('.').map(Number);
    let scope: 'private' | 'loopback' | 'link-local' | 'public' | 'unknown' = 'public';
    if (a === 127) scope = 'loopback';
    else if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) scope = 'private';
    else if (a === 169 && b === 254) scope = 'link-local';
    return { kind: 'ipv4', scope, ip: v };
  }
  if (v.includes(':')) {
    const scope = v === '::1' ? 'loopback' : v.startsWith('fe80') ? 'link-local' : v.startsWith('fc') || v.startsWith('fd') ? 'private' : 'public';
    return { kind: 'ipv6', scope, ip: v };
  }
  return { kind: 'unknown', scope: 'unknown', ip: v };
}

export interface WifiQr {
  ssid: string;
  security: string;
  password: string | null;
  hidden: boolean;
}

/** Parse a WIFI: QR payload (WIFI:T:WPA;S:MyNet;P:secret;H:false;;). Throws on non-Wi-Fi QR text. */
export function parseWifiQr(text: string): WifiQr {
  const raw = (text ?? '').trim();
  if (!/^WIFI:/i.test(raw)) throw new Error('This QR code is not a Wi-Fi QR code (it does not start with WIFI:).');
  const body = raw.slice(5);
  const unescape = (s: string) => s.replace(/\\([;,:\\"])/g, '$1');
  const get = (key: string): string | null => {
    const m = body.match(new RegExp(`${key}:((?:\\\\.|[^;])*)`, 'i'));
    return m ? unescape(m[1]) : null;
  };
  const ssid = get('S');
  if (!ssid) throw new Error('This Wi-Fi QR code has no network name (S:).');
  const sec = (get('T') ?? 'nopass').toUpperCase();
  return {
    ssid,
    security: sec === 'WPA' || sec === 'WPA2' || sec === 'WPA3' ? sec : sec === 'WEP' ? 'WEP' : sec === 'NOPASS' ? 'Open (no password)' : sec,
    password: get('P'),
    hidden: /^true$/i.test(get('H') ?? ''),
  };
}

/** Build a WIFI: payload (for the panel's "make a QR" helper). */
export function buildWifiQr(wifi: WifiQr): string {
  const esc = (s: string) => s.replace(/([;,:\\"])/g, '\\$1');
  const t = wifi.security.startsWith('Open') ? 'nopass' : wifi.security;
  return `WIFI:T:${t};S:${esc(wifi.ssid)};P:${esc(wifi.password ?? '')};H:${wifi.hidden ? 'true' : 'false'};;`;
}

/** Client-side per-day counter key (same semantics as the server counter: UTC day). */
export function toolUseDayKey(gateKey: string, day: string): string {
  return `jss_tool_use_${gateKey}_${day}`;
}
