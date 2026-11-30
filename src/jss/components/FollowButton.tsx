// @ts-nocheck
/**
 * Follow / unfollow button (SOCIAL AUDIT, 27 Nov 2026 — v47).
 *
 * Loads the follow status for `username` (GET
 * /community/users/:username/follow-status) and toggles it with
 * POST / DELETE /community/users/:username/follow. The label always
 * reflects the server's answer, never an optimistic guess: on a
 * failed toggle the previous state stays. Hidden when the row is
 * the signed-in user's own profile (currentUsername matches).
 */
import { useEffect, useState } from 'react';
import { createCommunityApi } from '../modules/community/community-api';
import { getApiBaseUrl } from '../modules/config';
import { getUserCsrfToken } from '../modules/ai/settings-api';
import { dispatchFollowChanged } from '../modules/community/community-api';

interface Props {
  username: string;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  csrfToken?: string;
  /** Signed-in username (lowercase) — own rows get no button. */
  currentUsername?: string | null;
}

export function FollowButton({ username, fetchFn, baseUrl = getApiBaseUrl(), csrfToken, currentUsername }: Props) {
  const [following, setFollowing] = useState<boolean | null>(null);
  const [followerCount, setFollowerCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mine = !!currentUsername && !!username && username.toLowerCase() === currentUsername.toLowerCase();

  useEffect(() => {
    if (!username || mine) return;
    let cancelled = false;
    void (async () => {
      try {
        const api = createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
        const res = await api.getFollowStatus(username);
        if (!cancelled && res.ok) {
          setFollowing(res.following);
          setFollowerCount(res.followerCount);
        }
      } catch {
        // Status unavailable — the button stays hidden rather than
        // guessing a state.
      }
    })();
    return () => { cancelled = true; };
  }, [username, mine, baseUrl, fetchFn, csrfToken]);

  if (mine || following === null) return null;

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const api = createCommunityApi({ baseUrl, fetchFn, csrfToken: csrfToken ?? getUserCsrfToken() ?? undefined, csrfRefresh: 'user' });
      const res = following ? await api.unfollowUser(username) : await api.followUser(username);
      if (!res.ok) {
        setError(res.error ?? 'Could not update the follow — try again.');
        return;
      }
      // Re-read the server state (counts included) instead of
      // trusting the toggle response alone.
      const status = await api.getFollowStatus(username);
      if (status.ok) {
        setFollowing(status.following);
        setFollowerCount(status.followerCount);
        dispatchFollowChanged(username, status.following);
      } else {
        setFollowing(!following);
        dispatchFollowChanged(username, !following);
      }
    } catch {
      setError('Could not update the follow — try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <span>
      <button
        type="button"
        className="btn small-btn"
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={following}
        aria-label={following ? `Unfollow @${username}` : `Follow @${username}`}
      >
        {busy ? '…' : following ? 'Following' : 'Follow'}
      </button>
      {followerCount !== null ? (
        <span aria-label={`${followerCount} followers`}> · {followerCount} follower{followerCount === 1 ? '' : 's'}</span>
      ) : null}
      {error ? <span role="alert"> {error}</span> : null}
    </span>
  );
}

export default FollowButton;
