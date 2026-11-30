// @ts-nocheck
/**
 * Tools §AG Stream 4 — pure logic for tools #44–70 (categories 6, 7, 8).
 *
 * Everything in this file is pure / dependency-free so it is unit-testable
 * in Node without a DOM, a camera, or a microphone. DOM / hardware access
 * lives in qr.ts, media.ts, device.ts and speed-test.ts.
 *
 * HONESTY (binding, §AG): no function here invents a value. Functions
 * that depend on a platform capability take the capability as an argument
 * (or return null / an explicit `available: false` result) so the UI can
 * say "not available on this device/browser" instead of guessing.
 *
 * Categories:
 *   6. Mobile & daily — #44 QR scanner, #45 QR generator, #46 flashlight,
 *      #47 sound level meter, #48 voice recorder, #49 TTS (EXISTS — see
 *      modules/text-to-speech), #50 STT (EXISTS — modules/speech-to-text),
 *      #51 notes & quick memo (EXISTS — modules/voice/voice-notes.ts),
 *      #52 password generator, #53 random number, #54 random picker,
 *      #55 screen magnifier.
 *   7. Extra smart — #56 document scanner, #57 image compressor,
 *      #58 file size converter, #59 Wi-Fi QR sharing, #60 internet speed test.
 *   8. Device tools — #61 battery health, #62 battery %, #63 storage,
 *      #64 RAM, #65 device information, #66 screen resolution,
 *      #67 vibration, #68 sensor tester, #69 colour picker,
 *      #70 brightness tester.
 */

/** One tool in the 100-tools surface. `gateKey` is the Free-plan feature key (server/lib/free-plan-limits.js — coordinator registers it). */
export interface ToolDef {
  id: number;
  key: string;
  name: string;
  category: 6 | 7 | 8;
  gateKey: string;
  /** What the tool honestly cannot do on some platforms. Shown in the UI. */
  limit: string;
  /** True when the tool already existed before §AG Stream 4. */
  preExisting: boolean;
}

export const TOOLS_S4: ToolDef[] = [
  { id: 44, key: 'qr_scanner', name: 'QR Code Scanner', category: 6, gateKey: 'tool_qr_scanner', limit: 'Needs a camera and camera permission. No camera / permission denied → the tool says so; it never pretends to scan.', preExisting: false },
  { id: 45, key: 'qr_generator', name: 'QR Code Generator', category: 6, gateKey: 'tool_qr_generator', limit: 'Generates a standard QR image locally (qrcode, MIT). Very long text may exceed QR capacity — the tool reports the error instead of a broken code.', preExisting: false },
  { id: 46, key: 'flashlight', name: 'Flashlight', category: 6, gateKey: 'tool_flashlight', limit: 'APK torch only (CameraManager). The web browser has no torch API — on the web this tool honestly says the torch is unavailable.', preExisting: false },
  { id: 47, key: 'sound_level', name: 'Sound Level Meter', category: 6, gateKey: 'tool_sound_level', limit: 'Relative dBFS from the mic (AnalyserNode), NOT calibrated dB SPL — no phone mic is a calibrated SPL meter. Needs mic permission.', preExisting: false },
  { id: 48, key: 'voice_recorder', name: 'Voice Recorder', category: 6, gateKey: 'tool_voice_recorder', limit: 'Records with MediaRecorder in the browser-supported format (usually webm/opus). Needs mic permission. Recordings stay on this device.', preExisting: false },
  { id: 49, key: 'tts', name: 'Text to Speech', category: 6, gateKey: 'tool_tts', limit: 'EXISTS (modules/text-to-speech, browser SpeechSynthesis). Voice quality / Urdu voices depend on the OS-installed voices.', preExisting: true },
  { id: 50, key: 'stt', name: 'Speech to Text', category: 6, gateKey: 'tool_stt', limit: 'EXISTS (modules/speech-to-text, Web Speech API). Chrome routes recognition through Google’s cloud service, so it needs internet.', preExisting: true },
  { id: 51, key: 'notes', name: 'Notes & Quick Memo', category: 6, gateKey: 'tool_notes', limit: 'EXISTS (modules/voice/voice-notes.ts). Local-only: there is no server notes route, so notes do not sync to other devices.', preExisting: true },
  { id: 52, key: 'password_generator', name: 'Password Generator', category: 6, gateKey: 'tool_password_generator', limit: 'Local crypto.getRandomValues only. Generated passwords are never sent anywhere or stored by the tool.', preExisting: false },
  { id: 53, key: 'random_number', name: 'Random Number Generator', category: 6, gateKey: 'tool_random_number', limit: 'crypto.getRandomValues where available, Math.random fallback (labelled as such). Not for security-critical use unless crypto-backed.', preExisting: false },
  { id: 54, key: 'random_picker', name: 'Random Picker', category: 6, gateKey: 'tool_random_picker', limit: 'Picks uniformly from the options the user typed. With fewer than 2 options there is nothing to pick — the tool says so.', preExisting: false },
  { id: 55, key: 'magnifier', name: 'Screen Magnifier', category: 6, gateKey: 'tool_magnifier', limit: 'Web zoom of a text/image area inside the app only. It cannot magnify the OS screen or other apps.', preExisting: false },
  { id: 56, key: 'document_scanner', name: 'Document Scanner', category: 7, gateKey: 'tool_document_scanner', limit: 'Camera capture + manual crop + PDF (pdf-lib). NO automatic edge detection / perspective AI — the crop is manual and the tool says so. OCR is not included.', preExisting: false },
  { id: 57, key: 'image_compressor', name: 'Image Compressor', category: 7, gateKey: 'tool_image_compressor', limit: 'Canvas re-encode (JPEG/WebP quality + max dimension). Real byte savings are shown; a PNG with transparency becomes JPEG only if the user chooses it.', preExisting: false },
  { id: 58, key: 'file_size_converter', name: 'File Size Converter', category: 7, gateKey: 'tool_file_size_converter', limit: 'Pure unit math (decimal 1000-based and binary 1024-based, both labelled). Converts numbers only — it does not read files.', preExisting: false },
  { id: 59, key: 'wifi_qr', name: 'Wi-Fi QR Sharing', category: 7, gateKey: 'tool_wifi_qr', limit: 'Builds a standard WIFI:T:... payload and renders it with the QR generator. The password is shown only while the user types it; nothing is stored.', preExisting: false },
  { id: 60, key: 'speed_test', name: 'Internet Speed Test', category: 7, gateKey: 'tool_speed_test', limit: 'REAL measurement only: timed downloads from https://speed.cloudflare.com (free, no key). Loopback/local-server numbers are never presented as internet speed. Failure is reported, never replaced with an invented number.', preExisting: false },
  { id: 61, key: 'battery_health', name: 'Battery Health Checker', category: 8, gateKey: 'tool_battery_health', limit: 'HONEST LIMIT: battery health % is NOT readable from any web API. This tool shows only what the Battery API exposes (level + charging) and states plainly that health % cannot be measured from the web.', preExisting: false },
  { id: 62, key: 'battery_percent', name: 'Battery Percentage Monitor', category: 8, gateKey: 'tool_battery_percent', limit: 'navigator.getBattery where the browser provides it (Chrome/Edge on Android). Safari/Firefox do not expose it — then the tool says unavailable instead of guessing. (Reading itself already existed in BatterySection / modules/voice/battery.ts; this tool wires it into the Tools surface.)', preExisting: true },
  { id: 63, key: 'storage_analyzer', name: 'Storage Analyzer', category: 8, gateKey: 'tool_storage_analyzer', limit: 'navigator.storage.estimate() — quota + usage for THIS web origin only, not the whole device. Browsers that do not expose it report unavailable.', preExisting: false },
  { id: 64, key: 'ram_monitor', name: 'RAM Usage Monitor', category: 8, gateKey: 'tool_ram_monitor', limit: 'performance.memory where available (Chromium only) — it is the JS heap of this tab, labelled APPROXIMATE, never presented as total device RAM.', preExisting: false },
  { id: 65, key: 'device_info', name: 'Device Information', category: 8, gateKey: 'tool_device_info', limit: 'Only what the browser truthfully exposes (user agent, platform, language, cores, screen). Nothing is inferred beyond that; unknown fields are shown as unknown.', preExisting: false },
  { id: 66, key: 'screen_resolution', name: 'Screen Resolution Checker', category: 8, gateKey: 'tool_screen_resolution', limit: 'Real screen.width/height, devicePixelRatio and viewport size, live. Nothing else is claimed.', preExisting: false },
  { id: 67, key: 'vibration', name: 'Vibration Tester', category: 8, gateKey: 'tool_vibration', limit: 'navigator.vibrate where the device supports it. iOS Safari and most desktops do not vibrate — the tool reports that instead of pretending.', preExisting: false },
  { id: 68, key: 'sensor_tester', name: 'Sensor Tester', category: 8, gateKey: 'tool_sensor_tester', limit: 'Lists ONLY sensors the browser actually exposes (DeviceMotion/DeviceOrientation events, AmbientLightSensor where present). A sensor that is not there is listed as not detected — never claimed.', preExisting: false },
  { id: 69, key: 'color_picker', name: 'Color Picker', category: 8, gateKey: 'tool_color_picker', limit: 'Picks a colour from an input / image pixel the user provides and converts HEX ↔ RGB ↔ HSL locally. It cannot sample colours from other apps or the OS screen.', preExisting: false },
  { id: 70, key: 'brightness', name: 'Brightness Tester', category: 8, gateKey: 'tool_brightness', limit: 'Web CANNOT read system brightness — the web tool says so honestly and offers an in-app preview-brightness slider only. Real system brightness read/set is APK-only (JssDeviceToolsPlugin) and needs the WRITE_SETTINGS permission.', preExisting: false },
];

export function toolByKey(key: string): ToolDef | undefined {
  return TOOLS_S4.find((t) => t.key === key);
}

export function toolById(id: number): ToolDef | undefined {
  return TOOLS_S4.find((t) => t.id === id);
}

/* ------------------------------------------------------------------ */
/* #52 Password generator (crypto-backed, pure over a random source).  */
/* ------------------------------------------------------------------ */

export interface PasswordOptions {
  length: number;
  lower?: boolean;
  upper?: boolean;
  digits?: boolean;
  symbols?: boolean;
}

const LOWER = 'abcdefghjkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*()-_=+';

export function passwordCharset(opts: PasswordOptions): string {
  let chars = '';
  if (opts.lower !== false) chars += LOWER;
  if (opts.upper !== false) chars += UPPER;
  if (opts.digits !== false) chars += DIGITS;
  if (opts.symbols) chars += SYMBOLS;
  return chars;
}

/** Generate a password. `randomByte` supplies one byte per call (defaults to crypto.getRandomValues). Throws on invalid options — never returns a weak fallback silently. */
export function generatePassword(
  opts: PasswordOptions,
  randomByte: () => number = defaultRandomByte,
): string {
  const length = Math.floor(opts.length);
  if (!Number.isFinite(length) || length < 4 || length > 128) {
    throw new Error('Password length must be a whole number from 4 to 128.');
  }
  const chars = passwordCharset(opts);
  if (chars.length === 0) throw new Error('At least one character set must be enabled.');
  let out = '';
  for (let i = 0; i < length; i++) out += chars[randomByte() % chars.length];
  return out;
}

export function defaultRandomByte(): number {
  const c = (globalThis as unknown as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) {
    const b = new Uint8Array(1);
    c.getRandomValues(b);
    return b[0];
  }
  // Labelled fallback: only used where crypto is unavailable (never in the browser path).
  return Math.floor(Math.random() * 256);
}

/** Strength label for a generated password (length + variety only — never a security guarantee). */
export function passwordStrength(password: string): 'weak' | 'fair' | 'strong' {
  const sets = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /[0-9]/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;
  if (password.length >= 16 && sets >= 3) return 'strong';
  if (password.length >= 10 && sets >= 2) return 'fair';
  return 'weak';
}

/* ------------------------------------------------------------------ */
/* #53 Random number / #54 Random picker.                              */
/* ------------------------------------------------------------------ */

/** Inclusive random integer in [min, max]. Throws when min > max or the range is not finite. */
export function randomInt(min: number, max: number, randomByte: () => number = defaultRandomByte): number {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi) {
    throw new Error('Random range needs min <= max, both finite numbers.');
  }
  const span = hi - lo + 1;
  // Rejection sampling so the distribution is uniform (no modulo bias).
  const limit = 256 - (256 % span);
  let b = randomByte();
  while (b >= limit) b = randomByte();
  return lo + (b % span);
}

/** Uniformly pick one option. Returns null when fewer than 2 options — the caller must say so. */
export function randomPick<T>(options: readonly T[], randomByte: () => number = defaultRandomByte): T | null {
  if (options.length < 2) return null;
  return options[randomInt(0, options.length - 1, randomByte)];
}

/** Split user-typed picker input (comma / newline separated) into clean options. */
export function parsePickerOptions(text: string): string[] {
  return text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* #58 File size converter.                                            */
/* ------------------------------------------------------------------ */

export const FILE_SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
export type FileSizeUnit = (typeof FILE_SIZE_UNITS)[number];

/** Convert a size between units. `base` 1000 = decimal (KB), 1024 = binary (KiB-style, labelled). */
export function convertFileSize(value: number, from: FileSizeUnit, to: FileSizeUnit, base: 1000 | 1024 = 1000): number {
  if (!Number.isFinite(value) || value < 0) throw new Error('File size must be a finite number >= 0.');
  const fromIdx = FILE_SIZE_UNITS.indexOf(from);
  const toIdx = FILE_SIZE_UNITS.indexOf(to);
  if (fromIdx < 0 || toIdx < 0) throw new Error('Unknown file-size unit.');
  return value * Math.pow(base, fromIdx - toIdx);
}

/** Human-readable size, e.g. 1536 B @1000 → "1.54 KB". Unit is always named. */
export function formatFileSize(bytes: number, base: 1000 | 1024 = 1000): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let idx = 0;
  while (value >= base && idx < FILE_SIZE_UNITS.length - 1) {
    value /= base;
    idx += 1;
  }
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 100) / 100;
  return `${rounded} ${FILE_SIZE_UNITS[idx]}`;
}

/* ------------------------------------------------------------------ */
/* #59 Wi-Fi QR payload (WIFI:T:... standard).                         */
/* ------------------------------------------------------------------ */

export type WifiAuth = 'WPA' | 'WEP' | 'nopass';

export function escapeWifiField(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/"/g, '\\"');
}

/** Build the standard Wi-Fi QR payload. Throws on empty SSID. Password is never stored — the string exists only in memory / the rendered QR. */
export function buildWifiQrPayload(ssid: string, password: string, auth: WifiAuth, hidden = false): string {
  const name = ssid.trim();
  if (!name) throw new Error('Wi-Fi network name (SSID) is required.');
  if (auth !== 'nopass' && !password) throw new Error('A password is required for WPA/WEP networks.');
  const parts = [`WIFI:T:${auth}`, `S:${escapeWifiField(name)}`];
  if (auth !== 'nopass') parts.push(`P:${escapeWifiField(password)}`);
  if (hidden) parts.push('H:true');
  return `${parts.join(';')};`;
}

/** Parse a WIFI:T:... payload back (used in tests + to validate what the scanner read). */
export function parseWifiQrPayload(payload: string): { ssid: string; auth: WifiAuth; hidden: boolean } | null {
  const m = /^WIFI:T:(WPA|WEP|nopass);S:((?:\\.|[^;])*);(?:P:((?:\\.|[^;])*);)?(?:H:(true|false);)?;?$/.exec(payload.trim());
  if (!m) return null;
  const unescape = (s: string) => s.replace(/\\(.)/g, '$1');
  return { auth: m[1] as WifiAuth, ssid: unescape(m[2]), hidden: m[4] === 'true' };
}

/* ------------------------------------------------------------------ */
/* #47 Sound level — dBFS from analyser RMS (relative, NOT SPL).       */
/* ------------------------------------------------------------------ */

/** RMS → dBFS. Silence (rms 0) → -Infinity is reported as null ("no signal"). */
export function rmsToDbfs(rms: number): number | null {
  if (!Number.isFinite(rms) || rms <= 0) return null;
  return 20 * Math.log10(rms);
}

/** dBFS → a 0–100 meter level for the UI. */
export function dbfsToMeter(dbfs: number | null): number {
  if (dbfs === null) return 0;
  return Math.max(0, Math.min(100, Math.round(((dbfs + 60) / 60) * 100)));
}

/** Plain-language band for a dBFS reading. */
export function dbfsBand(dbfs: number | null): string {
  if (dbfs === null) return 'No signal';
  if (dbfs < -50) return 'Very quiet';
  if (dbfs < -30) return 'Quiet';
  if (dbfs < -15) return 'Moderate';
  if (dbfs < -6) return 'Loud';
  return 'Very loud';
}

/* ------------------------------------------------------------------ */
/* #69 Colour conversions (HEX ↔ RGB ↔ HSL).                           */
/* ------------------------------------------------------------------ */

export interface Rgb { r: number; g: number; b: number }
export interface Hsl { h: number; s: number; l: number }

export function hexToRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

/* ------------------------------------------------------------------ */
/* #60 Speed test — pure stats over timed samples (network in speed-test.ts). */
/* ------------------------------------------------------------------ */

export interface SpeedSample { bytes: number; ms: number }

/** Mbps from timed download samples. Returns null when no usable sample exists — never an invented number. */
export function speedMbps(samples: readonly SpeedSample[]): number | null {
  const usable = samples.filter((s) => Number.isFinite(s.bytes) && Number.isFinite(s.ms) && s.bytes > 0 && s.ms > 0);
  if (usable.length === 0) return null;
  const totalBytes = usable.reduce((a, s) => a + s.bytes, 0);
  const totalMs = usable.reduce((a, s) => a + s.ms, 0);
  if (totalMs <= 0) return null;
  return Math.round(((totalBytes * 8) / (totalMs / 1000) / 1_000_000) * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* #65/#66 Device info formatting (pure over injected snapshots).      */
/* ------------------------------------------------------------------ */

export interface DeviceSnapshot {
  userAgent: string;
  platform: string;
  language: string;
  hardwareConcurrency: number | null;
  deviceMemoryGb: number | null;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  online: boolean;
  touchPoints: number;
}

export function describeDevice(snapshot: DeviceSnapshot): { label: string; value: string }[] {
  const unknown = 'Unknown';
  return [
    { label: 'Browser / OS', value: snapshot.userAgent || unknown },
    { label: 'Platform', value: snapshot.platform || unknown },
    { label: 'Language', value: snapshot.language || unknown },
    { label: 'CPU cores', value: snapshot.hardwareConcurrency === null ? unknown : String(snapshot.hardwareConcurrency) },
    { label: 'Device memory', value: snapshot.deviceMemoryGb === null ? 'Not exposed by this browser' : `~${snapshot.deviceMemoryGb} GB (approximate, Chromium only)` },
    { label: 'Screen', value: `${snapshot.screenWidth} × ${snapshot.screenHeight} px @ ${snapshot.devicePixelRatio}x` },
    { label: 'Viewport', value: `${snapshot.viewportWidth} × ${snapshot.viewportHeight} px` },
    { label: 'Touch points', value: String(snapshot.touchPoints) },
    { label: 'Online', value: snapshot.online ? 'Yes' : 'No' },
  ];
}

/** Vibration pattern validation: navigator.vibrate takes ms durations; invalid input → null (caller reports it). */
export function parseVibratePattern(input: string): number[] | null {
  const parts = input.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return [200];
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 10000)) return null;
  return nums;
}
