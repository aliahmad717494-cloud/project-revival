// @ts-nocheck
/** Action: youtube_search — official YouTube Data API v3 search
 *  (§AC-A, 19 Nov 2026; Ali approved).
 *
 *  Async — run via `executeCommandAsync` / `processTurn`. The browser
 *  NEVER calls Google directly: it POSTs to the local chat server
 *  (`/api/v1/youtube/search`, same origin), and the server calls
 *  search.list with the admin-configured key. No key exists anywhere
 *  in this module.
 *
 *  Honesty: when the server answers not_configured / quota_exceeded
 *  / transport failure the outcome is `unavailable` with the
 *  server's honest message — never an invented result list.
 *  There is NO download path here (needs YouTube's written
 *  approval — never built).
 */
import type { ActionDefinition, ActionOutcome } from './types';
import { getApiBaseUrl } from '../config';

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  description: string;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  url: string;
}

/**
 * Build the semi-auto WhatsApp share text for a set of results
 * (client taps the wa.me link and sends it themselves — the agent
 * never sends a message). Also used by YouTubeSearchPanel.
 */
export function buildYouTubeShareText(query: string, results: YouTubeSearchResult[], maxItems = 5): string {
  const cleanQuery = typeof query === 'string' ? query.trim() : '';
  const lines = [`YouTube par "${cleanQuery}" — Ali AI Voice Agent se:`];
  for (const r of results.slice(0, Math.max(0, Math.min(maxItems, 10)))) {
    lines.push(`• ${r.title}${r.channelTitle ? ` — ${r.channelTitle}` : ''}\n  ${r.url}`);
  }
  if (results.length > maxItems) lines.push(`…aur ${results.length - maxItems} videos`);
  return lines.join('\n');
}

const BACKEND_DOWN_MESSAGE =
  'YouTube search ke liye chat backend available nahi hai — kuch der baad dobara koshish karain.';

export const youtubeSearchAction: ActionDefinition = {
  name: 'youtube_search',
  intents: ['youtube_search'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'youtube_search') return { status: 'invalid', message: 'Not a youtube_search command.' };
    const query = typeof cmd.query === 'string' ? cmd.query.trim() : '';
    if (!query) return { status: 'invalid', message: 'YouTube par kya dikhaon? Search query batayen.' };
    const baseUrl = ctx?.infoBaseUrl ?? getApiBaseUrl();
    const fetchFn = ctx?.infoFetch ?? globalThis.fetch;
    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}/youtube/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, maxResults: 5 }),
      });
    } catch {
      return { status: 'unavailable', message: BACKEND_DOWN_MESSAGE };
    }
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok || !body?.ok) {
      const message = typeof body?.error?.message === 'string' && body.error.message
        ? body.error.message
        : typeof body?.message === 'string' && body.message
          ? body.message
          : BACKEND_DOWN_MESSAGE;
      return { status: 'unavailable', message };
    }
    const results: YouTubeSearchResult[] = Array.isArray(body.results) ? body.results : [];
    if (results.length === 0) {
      return { status: 'done_locally', message: `YouTube par "${query}" ke liye koi video nahi mili.` };
    }
    const top = results[0];
    const remaining = typeof body?.quota?.remaining === 'number' ? body.quota.remaining : null;
    let message = `YouTube par "${query}" — ${results.length} video${results.length === 1 ? '' : 's'} mili. Pehli: ${top.title}${top.channelTitle ? ` — ${top.channelTitle}` : ''}.`;
    if (remaining !== null && remaining <= 5) {
      message += ` Aaj ki search limit mein sirf ${remaining} reh gayi hai.`;
    }
    return { status: 'done_locally', message };
  },
};
