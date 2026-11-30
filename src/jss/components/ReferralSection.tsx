// @ts-nocheck
/**
 * Client Referral section (§AF Stream 2, 20 Nov 2026; migration v30).
 *
 *   GET /api/v1/me/referrals — own UID, own referral link, current
 *   bonus amount, joins (credited/pending/blocked), credits earned,
 *   credits spent, usable balance, own referral rows.
 *
 * 1 credit = 1 extra chat message beyond the daily allowance. The
 * bonus is credited only after a referred client sends their first
 * counted chat message — signup alone earns nothing (see
 * docs/REFERRAL-SYSTEM.md). Every number shown comes from the API
 * response; nothing is invented. The link is the app origin plus
 * the server-returned `/?ref=JS-0001` path.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, readBody, type SectionProps } from './_shared/SectionKit';

export interface ReferralSectionProps extends SectionProps {}

interface ReferralRow {
  referrerUid: string;
  referredEmail: string;
  referredUid: string | null;
  status: 'pending' | 'credited' | 'blocked';
  blockReason: string | null;
  bonusCredits: number | null;
  createdAt: number;
}

interface MyReferrals {
  uid: string | null;
  email: string;
  referralLink: string | null;
  bonusCredits: number;
  joins: number;
  creditedJoins: number;
  pendingJoins: number;
  blockedJoins: number;
  creditsEarned: number;
  creditsSpent: number;
  referralBalance: number;
  referrals: ReferralRow[];
  referredBy: { referrerUid: string; status: string; bonusCredits: number | null } | null;
}

export function ReferralSection({ baseUrl = getApiBaseUrl(), fetchFn, skipInitialLoad = false }: ReferralSectionProps) {
  const [data, setData] = useState<MyReferrals | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/me/referrals`, { credentials: 'same-origin' });
      const body = await readBody(res);
      if (!res.ok) {
        setError(body?.error?.message ?? `Referrals load nahi ho sakay (server answered ${res.status}).`);
      } else {
        setData(body as MyReferrals);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  const fullLink = data?.referralLink
    ? `${typeof window !== 'undefined' && window.location?.origin ? window.location.origin : ''}${data.referralLink}`
    : null;

  async function copyLink() {
    if (!fullLink) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullLink);
        setCopied(true);
        return;
      }
      throw new Error('clipboard unavailable');
    } catch {
      // Fallback: select the link text so the user can copy it by hand.
      setCopied(false);
      const input = document.querySelector<HTMLInputElement>('input[data-referral-link]');
      if (input) {
        input.focus();
        input.select();
      }
    }
  }

  if (loading) return <p>Referrals load ho rahay hain…</p>;
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>No referral data yet — sign in and try again.</p>;

  return (
    <div>
      <p>
        <small>
          Share your link — when a new client joins through it <strong>and</strong> sends their first chat
          message, you earn <strong>{data.bonusCredits} credits</strong>. 1 credit = 1 extra chat message
          beyond your daily allowance. Signup alone earns nothing.
        </small>
      </p>
      {data.uid ? (
        <p>Your client ID: <strong>{data.uid}</strong></p>
      ) : null}
      {fullLink ? (
        <p>
          <label>
            Your referral link
            <input data-referral-link type="text" readOnly value={fullLink} />
          </label>{' '}
          <button type="button" onClick={() => void copyLink()}>{copied ? 'Copied!' : 'Copy link'}</button>
        </p>
      ) : null}
      <p>
        Referral balance: <strong>{data.referralBalance} credits</strong>
        {' '}· Earned: {data.creditsEarned} · Spent: {data.creditsSpent}
      </p>
      <p>
        Joins: {data.joins} · Credited: {data.creditedJoins} · Waiting for first chat: {data.pendingJoins}
        {data.blockedJoins > 0 ? ` · Blocked (self-referral): ${data.blockedJoins}` : ''}
      </p>
      {data.referrals.length > 0 ? (
        <ul>
          {data.referrals.map((r) => (
            <li key={`${r.referredEmail}-${r.createdAt}`}>
              {r.referredEmail} — {r.status}
              {r.status === 'credited' && r.bonusCredits !== null ? ` (+${r.bonusCredits} credits)` : ''}
              {r.status === 'blocked' && r.blockReason ? ` (${r.blockReason})` : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p><small>No one has joined through your link yet.</small></p>
      )}
      {data.referredBy ? (
        <p><small>You joined through {data.referredBy.referrerUid} ({data.referredBy.status}).</small></p>
      ) : null}
    </div>
  );
}

export default ReferralSection;
