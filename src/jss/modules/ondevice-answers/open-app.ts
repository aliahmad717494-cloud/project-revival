// @ts-nocheck
/**
 * On-device open-app (§AL Stream 2, 21 Nov 2026).
 *
 * "Hey Ali, open TikTok" previously parsed to nothing — the web URL
 * helper in `voice/app-opener.ts` had no callers, so the command
 * died. THIS module is the voice path: resolve the spoken app name
 * to a real Android package + web fallback, then open it through
 * the native bridge (`jssNative.openApp`, Capacitor plugin) when the
 * APK is running, else on the web.
 *
 * Honesty: the result says HOW it opened — native app, or a web page
 * in the browser. The web path NEVER claims the native app itself
 * opened. An app that is not in the catalogue is `null` (unknown),
 * never a guessed package name. OEM-varying apps (camera, gallery)
 * are deliberately NOT listed — their package names differ per phone.
 */
import { isJssNativeAvailable, jssNative } from '../jss-native-bridge';

export interface OpenAppCatalogEntry {
  /** Canonical id. */
  id: string;
  /** Spoken aliases (lowercase, normalised). */
  aliases: string[];
  label: string;
  /** Android package, or null for bridge-special apps (settings/phone). */
  packageName: string | null;
  /** Native scheme / intent data (informational; the bridge opens by package). */
  scheme: string | null;
  /** Web fallback URL, or null when there is no web equivalent. */
  webUrl: string | null;
  /** Search URL builder, when the app has a web search. */
  searchUrl?: (query: string) => string;
}

const enc = (s: string) => encodeURIComponent(s);

export const OPEN_APP_CATALOGUE: readonly OpenAppCatalogEntry[] = [
  { id: 'tiktok', aliases: ['tiktok', 'tik tok'], label: 'TikTok', packageName: 'com.zhiliaoapp.musically', scheme: 'snssdk1128://', webUrl: 'https://www.tiktok.com/', searchUrl: (q) => `https://www.tiktok.com/search?q=${enc(q)}` },
  { id: 'youtube', aliases: ['youtube', 'yt'], label: 'YouTube', packageName: 'com.google.android.youtube', scheme: 'vnd.youtube://', webUrl: 'https://www.youtube.com/', searchUrl: (q) => `https://www.youtube.com/results?search_query=${enc(q)}` },
  { id: 'whatsapp', aliases: ['whatsapp'], label: 'WhatsApp', packageName: 'com.whatsapp', scheme: 'whatsapp://', webUrl: 'https://web.whatsapp.com/' },
  { id: 'instagram', aliases: ['instagram', 'insta'], label: 'Instagram', packageName: 'com.instagram.android', scheme: 'instagram://', webUrl: 'https://www.instagram.com/' },
  { id: 'facebook', aliases: ['facebook', 'fb'], label: 'Facebook', packageName: 'com.facebook.katana', scheme: 'fb://', webUrl: 'https://www.facebook.com/' },
  { id: 'play-store', aliases: ['play store', 'playstore', 'google play', 'play store app'], label: 'Play Store', packageName: 'com.android.vending', scheme: 'market://', webUrl: 'https://play.google.com/store', searchUrl: (q) => `https://play.google.com/store/search?q=${enc(q)}&c=apps` },
  { id: 'chrome', aliases: ['chrome', 'google chrome', 'browser'], label: 'Chrome', packageName: 'com.android.chrome', scheme: 'googlechrome://', webUrl: 'https://www.google.com/' },
  { id: 'gmail', aliases: ['gmail', 'mail', 'google mail', 'email'], label: 'Gmail', packageName: 'com.google.android.gm', scheme: 'googlegmail://', webUrl: 'https://mail.google.com/' },
  { id: 'maps', aliases: ['maps', 'google maps'], label: 'Google Maps', packageName: 'com.google.android.apps.maps', scheme: 'geo:0,0', webUrl: 'https://maps.google.com/' },
  { id: 'spotify', aliases: ['spotify'], label: 'Spotify', packageName: 'com.spotify.music', scheme: 'spotify://', webUrl: 'https://open.spotify.com/' },
  { id: 'messages', aliases: ['messages', 'sms', 'message app'], label: 'Messages', packageName: 'com.google.android.apps.messaging', scheme: 'sms:', webUrl: null },
  { id: 'clock', aliases: ['clock', 'ghari'], label: 'Clock', packageName: 'com.google.android.deskclock', scheme: null, webUrl: null },
  { id: 'calculator', aliases: ['calculator', 'calc'], label: 'Calculator', packageName: 'com.google.android.calculator', scheme: null, webUrl: null },
  { id: 'phone', aliases: ['phone', 'dialer', 'calls', 'phone app'], label: 'Phone', packageName: null, scheme: 'tel:', webUrl: null },
  { id: 'settings', aliases: ['settings', 'setting'], label: 'Settings', packageName: null, scheme: null, webUrl: null },
];

export interface OpenAppRequest {
  entry: OpenAppCatalogEntry;
  /** Optional search text ("open TikTok and search cats"). */
  query?: string;
}

function findEntry(name: string): OpenAppCatalogEntry | null {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!n) return null;
  for (const entry of OPEN_APP_CATALOGUE) {
    if (entry.aliases.includes(n) || entry.id === n) return entry;
  }
  return null;
}

/**
 * Parse "open TikTok" / "open TikTok and search cats" /
 * "TikTok kholo" / "TikTok khol do" / "TikTok mein cats search karo".
 * Returns null for anything that is not an open-app command for a
 * KNOWN app — never a guessed package.
 */
export function resolveOpenApp(text: string): OpenAppRequest | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  // "open <app> and search <q>" (EN).
  let m = t.match(/^open\s+(.+?)\s+and\s+search\s+(.+)$/);
  if (m) {
    const entry = findEntry(m[1]!);
    const q = (m[2] ?? '').trim();
    return entry && q ? { entry, query: q } : null;
  }
  // "<app> mein/par <q> search karo" (Roman Urdu).
  m = t.match(/^(.+?)\s+(?:mein|main|par|pe)\s+(.+?)\s+search\s+karo$/);
  if (m) {
    const entry = findEntry(m[1]!);
    const q = (m[2] ?? '').trim();
    return entry && q ? { entry, query: q } : null;
  }
  // "open <app>" / "kholo <app>" (EN + Roman Urdu).
  m = t.match(/^(?:open|kholo|khol do|khol)\s+(.+)$/);
  if (m) {
    const entry = findEntry(m[1]!);
    return entry ? { entry } : null;
  }
  // "<app> kholo" / "<app> khol do" / "<app> open karo" (Roman Urdu).
  m = t.match(/^(.+?)\s+(?:kholo|khol do|kholna|open karo)$/);
  if (m) {
    const entry = findEntry(m[1]!);
    return entry ? { entry } : null;
  }
  return null;
}

export type OpenAppOutcome =
  | { opened: true; method: 'native'; note: string }
  | { opened: true; method: 'web'; url: string; note: string }
  | { opened: false; method: 'none'; note: string };

/**
 * Open a resolved app. Native bridge first (APK); web fallback in
 * the browser when the app has a web URL; honest failure otherwise.
 * `openUrl` is injectable for tests (defaults to window.open).
 */
export async function openAppOnDevice(
  req: OpenAppRequest,
  options: { openUrl?: (url: string) => boolean | void } = {},
): Promise<OpenAppOutcome> {
  const label = req.entry.label;
  const native = isJssNativeAvailable();
  // Bridge-special apps first.
  if (req.entry.id === 'settings') {
    if (native) {
      try {
        await jssNative.openAppSettings();
        return { opened: true, method: 'native', note: `Opening ${label} on your phone.` };
      } catch { /* fall through to the honest failure below */ }
    }
    return { opened: false, method: 'none', note: `I can't open ${label} from here — open it from your phone's settings.` };
  }
  if (req.entry.id === 'phone') {
    if (native) {
      try {
        await jssNative.openDialer();
        return { opened: true, method: 'native', note: `Opening the phone dialer.` };
      } catch { /* fall through */ }
    }
    return { opened: false, method: 'none', note: `I can't open the phone dialer from here — tap the Phone app.` };
  }
  if (native && req.entry.packageName) {
    try {
      if (req.query) {
        await jssNative.openAppSearch(req.entry.packageName, req.query);
      } else {
        await jssNative.openApp(req.entry.packageName);
      }
      return {
        opened: true,
        method: 'native',
        note: req.query
          ? `Opening ${label} to search for “${req.query}” on your phone.`
          : `Opening ${label} on your phone.`,
      };
    } catch {
      // Native launch failed — try the web fallback below instead of
      // claiming it opened.
    }
  }
  const webUrl = req.query && req.entry.searchUrl ? req.entry.searchUrl(req.query) : req.entry.webUrl;
  if (webUrl) {
    const opener = options.openUrl ?? ((url: string) => {
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(url, '_blank', 'noopener');
        return true;
      }
      return false;
    });
    const ok = opener(webUrl);
    if (ok !== false) {
      return {
        opened: true,
        method: 'web',
        url: webUrl,
        note: `Opening ${label} on the web — the app itself opens on your phone when it is installed.`,
      };
    }
  }
  if (req.entry.webUrl === null) {
    return { opened: false, method: 'none', note: `I can't open ${label} from this browser — it needs the app on your phone. Tap its icon instead.` };
  }
  return { opened: false, method: 'none', note: `I couldn't open ${label} — the browser blocked the new tab. Tap the ${label} icon instead.` };
}
