// @ts-nocheck
/**
 * S3 — N6 Open apps by voice.
 * Web implementation: intent URLs where the platform supports them,
 * opened in a new tab with a clear label. The TRUE in-app open is
 * APK-native (intent strings documented below for S5).
 *
 * HONEST LABEL: "Opens the store / website — the native app opens on
 * your phone when installed." The web version NEVER claims the app
 * itself opened when only a web page opened.
 *
 * Native intent strings for S5 (Android, APK):
 * - TikTok open: Intent { action: VIEW, data: "snssdk1128://", package: "com.zhiliaoapp.musically" }
 *   search: "snssdk1128://search?keyword=<q>" (fallback: https://www.tiktok.com/search?q=<q>)
 * - Play Store app page: "market://details?id=<package>" (fallback: https://play.google.com/store/apps/details?id=<package>)
 *   search: "market://search?q=<q>"
 */
export type OpenAppRequest =
  | { app: 'tiktok'; query?: string }
  | { app: 'play-store'; query?: string; packageId?: string }
  | { app: 'youtube'; query?: string }
  | { app: 'whatsapp'; phone?: string }
  | { app: 'unknown'; raw: string };

export interface OpenAppResult {
  url: string;
  label: string;
  nativeIntent: string;
}

const enc = (s: string) => encodeURIComponent(s);

/** Parse "open TikTok" / "open TikTok and search X" / "open Play Store and search/install Y". */
export function parseOpenAppCommand(text: string): OpenAppRequest | null {
  const t = text.trim().toLowerCase();
  const searchMatch = t.match(/open\s+(.+?)\s+and\s+search\s+(.+)$/);
  const installMatch = t.match(/open\s+play\s*store\s+and\s+(?:install|search)\s+(.+)$/);
  const openMatch = t.match(/^open\s+(.+)$/);
  if (installMatch) return { app: 'play-store', query: installMatch[1].trim() };
  if (searchMatch) {
    const app = searchMatch[1].trim();
    const q = searchMatch[2].trim();
    if (/tiktok/.test(app)) return { app: 'tiktok', query: q };
    if (/play\s*store/.test(app)) return { app: 'play-store', query: q };
    if (/youtube/.test(app)) return { app: 'youtube', query: q };
    return { app: 'unknown', raw: text };
  }
  if (openMatch) {
    const app = openMatch[1].trim();
    if (/tiktok/.test(app)) return { app: 'tiktok' };
    if (/play\s*store/.test(app)) return { app: 'play-store' };
    if (/youtube/.test(app)) return { app: 'youtube' };
    if (/whatsapp/.test(app)) return { app: 'whatsapp' };
    return { app: 'unknown', raw: text };
  }
  return null;
}

export function openAppUrl(req: OpenAppRequest): OpenAppResult | null {
  switch (req.app) {
    case 'tiktok':
      return req.query
        ? { url: `https://www.tiktok.com/search?q=${enc(req.query)}`, label: 'Opens TikTok search on the web — the native app opens on your phone when installed.', nativeIntent: `snssdk1128://search?keyword=${enc(req.query)}` }
        : { url: 'https://www.tiktok.com/', label: 'Opens TikTok on the web — the native app opens on your phone when installed.', nativeIntent: 'snssdk1128://' };
    case 'play-store':
      if (req.packageId) {
        return { url: `https://play.google.com/store/apps/details?id=${enc(req.packageId)}`, label: 'Opens the app’s Play Store page — tap Install there, or open it in the app when installed.', nativeIntent: `market://details?id=${enc(req.packageId)}` };
      }
      return req.query
        ? { url: `https://play.google.com/store/search?q=${enc(req.query)}&c=apps`, label: 'Opens Play Store search on the web — the native app opens on your phone when installed.', nativeIntent: `market://search?q=${enc(req.query)}` }
        : { url: 'https://play.google.com/store', label: 'Opens the Play Store on the web.', nativeIntent: 'market://search?q=' };
    case 'youtube':
      return req.query
        ? { url: `https://www.youtube.com/results?search_query=${enc(req.query)}`, label: 'Opens YouTube search on the web — the native app opens on your phone when installed.', nativeIntent: `vnd.youtube://results?search_query=${enc(req.query)}` }
        : { url: 'https://www.youtube.com/', label: 'Opens YouTube on the web.', nativeIntent: 'vnd.youtube://' };
    case 'whatsapp':
      return { url: 'https://web.whatsapp.com/', label: 'Opens WhatsApp Web — the native app opens on your phone when installed.', nativeIntent: 'whatsapp://' };
    default:
      return null;
  }
}
