// @ts-nocheck
/**
 * Sports scores section (Track S4, G87).
 *
 *   GET /api/v1/sports/scores?league=   (TheSportsDB V2 league id, e.g. 4328; 'all')
 *       -> { scores: [{ homeTeam, awayTeam, homeScore, awayScore, status, league, sport, date, time }] }
 *       Without a stored key the server answers 503 needs-key.
 *
 * HONESTY: scores need a provider API key, set by the admin.
 * Without a key this panel says so and never invents a score.
 */
import { ReadPanel, type SectionProps } from './_shared/SectionKit';
import { getApiBaseUrl } from '../modules/config';
import { useState } from 'react';

export interface SportsSectionProps extends SectionProps {}

export function SportsSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SportsSectionProps) {
  const [league, setLeague] = useState('all');
  return (
    <section aria-label="Sports scores" data-testid="sports-section">
      <h2>Sports Scores</h2>
      <p>Live scores aren&rsquo;t available yet — they need a key from your admin.</p>
      <label>
        League
        <select value={league} onChange={(e) => setLeague(e.target.value)}>
          <option value="all">All leagues</option>
          <option value="4328">English Premier League (4328)</option>
        </select>
      </label>
      <ReadPanel
        key={league}
        userEmail={userEmail} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title={`Scores — ${league}`} testId="sports-scores"
        url={`/sports/scores?league=${encodeURIComponent(league)}`} listKey="scores"
        emptyText="No scores — live scores need a key from your admin, or the league is out of season."
        renderItem={(s: any) => `${s.homeTeam ?? '?'} ${s.homeScore ?? '-'} vs ${s.awayScore ?? '-'} ${s.awayTeam ?? '?'}${s.status ? ` — ${s.status}` : ''}${s.league ? ` — ${s.league}` : ''}${s.date ? ` — ${s.date}` : ''}`}
      />
    </section>
  );
}

export default SportsSection;
