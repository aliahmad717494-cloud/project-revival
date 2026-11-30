// @ts-nocheck
/**
 * Admin Referral section (§AF Stream 2, 20 Nov 2026; migration v30).
 *
 *   GET /api/v1/admin/referrals/settings          current bonus amount
 *   PUT /api/v1/admin/referrals/settings { bonusCredits }
 *   GET /api/v1/admin/referrals/stats             totals
 *   GET /api/v1/admin/referrals?status=&limit=    recent referrals
 *   GET /api/v1/admin/referrals/clients/:uid      per-client stats
 *
 * The bonus is a whole number 1..10000 (default 5). Out-of-range is
 * rejected by the server with 400 — this section shows the server
 * message as-is and never clamps. Every number shown comes from an
 * API response; nothing is invented. No payment logic here — referral
 * credits are bonus chat messages, not a purchase (checkout stays 501).
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface ReferralAdminSectionProps extends SectionProps {}

interface ReferralRow {
  id: number;
  referrerEmail: string;
  referrerUid: string;
  referredEmail: string;
  referredUid: string | null;
  refCode: string;
  status: 'pending' | 'credited' | 'blocked';
  blockReason: string | null;
  bonusCredits: number | null;
  createdAt: number;
}

interface ReferralStats {
  total: number;
  pending: number;
  credited: number;
  blocked: number;
  creditsGranted: number;
  creditsSpent: number;
  bonusCredits: number;
}

interface ClientReferralStats {
  uid: string;
  email: string;
  referralLink: string;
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

export function ReferralAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: ReferralAdminSectionProps) {
  const [bonus, setBonus] = useState<number | null>(null);
  const [bonusMin, setBonusMin] = useState(1);
  const [bonusMax, setBonusMax] = useState(10000);
  const [bonusInput, setBonusInput] = useState('');
  const [stats, setStats] = useState<ReferralStats | null>(null);
  const [rows, setRows] = useState<ReferralRow[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [lookupUid, setLookupUid] = useState('');
  const [lookup, setLookup] = useState<ClientReferralStats | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const settingsRes = await doFetch(`${baseUrl}/admin/referrals/settings`, { headers: authHeaders(csrfToken, 'GET') });
      const settingsBody = await readBody(settingsRes);
      if (!settingsRes.ok) {
        setError(settingsBody?.error?.message ?? `Referral settings load nahi ho sakay (server answered ${settingsRes.status}).`);
      } else {
        if (typeof settingsBody?.bonusCredits === 'number') {
          setBonus(settingsBody.bonusCredits);
          setBonusInput(String(settingsBody.bonusCredits));
        }
        if (typeof settingsBody?.min === 'number') setBonusMin(settingsBody.min);
        if (typeof settingsBody?.max === 'number') setBonusMax(settingsBody.max);
      }
      const statsRes = await doFetch(`${baseUrl}/admin/referrals/stats`, { headers: authHeaders(csrfToken, 'GET') });
      const statsBody = await readBody(statsRes);
      if (statsRes.ok) setStats(statsBody as ReferralStats);
      const listRes = await doFetch(`${baseUrl}/admin/referrals?limit=50`, { headers: authHeaders(csrfToken, 'GET') });
      const listBody = await readBody(listRes);
      if (listRes.ok && Array.isArray(listBody?.referrals)) setRows(listBody.referrals as ReferralRow[]);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function saveBonus() {
    const doFetch = fetchFn ?? fetch;
    const value = Number(bonusInput);
    setNotice(null);
    setError(null);
    if (!Number.isInteger(value)) {
      setError('Bonus credits must be a whole number.');
      return;
    }
    setSaving(true);
    try {
      const res = await doFetch(`${baseUrl}/admin/referrals/settings`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ bonusCredits: value }),
      });
      const body = await readBody(res);
      if (!res.ok) {
        setError(body?.error?.message ?? `Bonus save nahi ho saka (server answered ${res.status}).`);
      } else {
        setBonus(body?.bonusCredits ?? value);
        setNotice(`Referral bonus set to ${body?.bonusCredits ?? value} credits.`);
        await load();
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  async function lookupClient() {
    const doFetch = fetchFn ?? fetch;
    const uid = lookupUid.trim().toUpperCase();
    setLookup(null);
    setLookupError(null);
    if (!uid) {
      setLookupError('A client UID is required (JS-0001…).');
      return;
    }
    try {
      const res = await doFetch(`${baseUrl}/admin/referrals/clients/${encodeURIComponent(uid)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok) {
        setLookupError(body?.error?.message ?? `Client ${uid} nahi mila (server answered ${res.status}).`);
      } else {
        setLookup(body as ClientReferralStats);
      }
    } catch {
      setLookupError(BACKEND_UNAVAILABLE);
    }
  }

  if (loading) return <p>Referrals load ho rahay hain…</p>;

  return (
    <div className="admin-section">
      <h3>Referrals</h3>
      <p>
        <small>
          When a new client joins through a referrer&apos;s link <strong>and</strong> sends their first chat
          message, the referrer earns the bonus below (1 credit = 1 extra chat message beyond the daily
          allowance). Signup alone earns nothing. Self-referrals are blocked. No payments involved.
        </small>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}
      <p>
        <label>
          Bonus credits per activated referral ({bonusMin}–{bonusMax})
          <input
            type="number"
            value={bonusInput}
            onChange={(e) => setBonusInput(e.target.value)}
            min={bonusMin}
            max={bonusMax}
            step={1}
          />
        </label>{' '}
        <button type="button" onClick={() => void saveBonus()} disabled={saving}>
          {saving ? 'Saving…' : 'Save bonus'}
        </button>
        {bonus !== null ? <span> Current bonus: <strong>{bonus} credits</strong></span> : null}
      </p>
      {stats ? (
        <p>
          Referrals: {stats.total} · Credited: {stats.credited} · Waiting for first chat: {stats.pending} ·
          Blocked: {stats.blocked} · Credits granted: {stats.creditsGranted} · Credits spent: {stats.creditsSpent}
        </p>
      ) : null}
      <p>
        <label>
          Look up a client by UID
          <input type="text" value={lookupUid} onChange={(e) => setLookupUid(e.target.value)} placeholder="JS-0001" />
        </label>{' '}
        <button type="button" onClick={() => void lookupClient()}>Look up</button>
      </p>
      {lookupError ? <p role="alert">{lookupError}</p> : null}
      {lookup ? (
        <div>
          <p>
            <strong>{lookup.uid}</strong> ({lookup.email}) — link: {lookup.referralLink} — Joins: {lookup.joins} ·
            Credited: {lookup.creditedJoins} · Waiting: {lookup.pendingJoins} · Blocked: {lookup.blockedJoins} ·
            Earned: {lookup.creditsEarned} credits · Spent: {lookup.creditsSpent} · Balance: <strong>{lookup.referralBalance} credits</strong>
          </p>
          {lookup.referredBy ? (
            <p><small>Joined through {lookup.referredBy.referrerUid} ({lookup.referredBy.status}).</small></p>
          ) : null}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <table>
          <thead>
            <tr><th>Referrer</th><th>Referred</th><th>Status</th><th>Bonus</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.referrerUid}</td>
                <td>{r.referredEmail}{r.referredUid ? ` (${r.referredUid})` : ''}</td>
                <td>{r.status}{r.blockReason ? ` (${r.blockReason})` : ''}</td>
                <td>{r.bonusCredits !== null ? `${r.bonusCredits} credits` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p><small>No referrals yet.</small></p>
      )}
    </div>
  );
}

export default ReferralAdminSection;
