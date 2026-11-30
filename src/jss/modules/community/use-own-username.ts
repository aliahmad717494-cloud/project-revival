// @ts-nocheck
/**
 * MASTER UPGRADE (26 Nov 2026) — signed-in user's own username.
 *
 * Best-effort: reads GET /me/profile once. Signed out, or the
 * endpoint unavailable, reads as anonymous (null) — never an error
 * state, never a guessed username. Used so the feed can offer
 * edit/delete on the user's own posts without App.tsx having to
 * hold profile state.
 */
import { useEffect, useState } from 'react';
import { UserApi } from '../ai/settings-api';

export function useOwnUsername({ fetchFn, baseUrl }: { fetchFn?: typeof fetch; baseUrl?: string }): string | null {
  const [username, setUsername] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const api = new UserApi({ baseUrl, fetchFn });
        const result = await api.getMyProfile();
        if (!cancelled && result.profile?.username) setUsername(result.profile.username.toLowerCase());
      } catch {
        // Signed out or unavailable — the feed still works anonymously.
      }
    })();
    return () => { cancelled = true; };
  }, [baseUrl, fetchFn]);
  return username;
}
