// @ts-nocheck
/**
 * News section — headlines by topic (Track S4, G85 + H3-28).
 *
 *   GET /api/v1/news?topic=   -> BBC News RSS { headlines: [{ title, link, publishedAt }], source: 'bbc-news-rss' }
 *
 * Topic follows are stored locally (this device only). Headlines show
 * their source and published date from the API response.
 */
import { ReadPanel, type SectionProps } from './_shared/SectionKit';
import { getApiBaseUrl } from '../modules/config';
import { useEffect, useState } from 'react';
import { defaultNewsTopic } from '../modules/currency/country-currency';
import { countryNameForCode } from '../modules/ai/countries';

export interface NewsSectionProps extends SectionProps {}

export function NewsSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false, locationCountry }: NewsSectionProps) {
  const TOPICS = ['Pakistan', 'World', 'Sports', 'Technology', 'Business'];
  // P6 gap (e): the default topic follows the user's country.
  // Pakistan keeps its Pakistan topic; every other country gets
  // World, because the BBC RSS backend has no per-country feed — a
  // country name as a topic would silently fall back to the top feed.
  const isNonPk = !!locationCountry && locationCountry.trim().toUpperCase() !== 'PK';
  const countryName = locationCountry ? countryNameForCode(locationCountry) ?? locationCountry : null;
  const [topic, setTopic] = useState(defaultNewsTopic(locationCountry));
  const [followed, setFollowed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('ali-ai-voice-agent.news-topics.v1') ?? '[]');
    } catch { return []; }
  });
  useEffect(() => {
    try { localStorage.setItem('ali-ai-voice-agent.news-topics.v1', JSON.stringify(followed)); } catch { /* storage unavailable */ }
  }, [followed]);
  function toggleFollow(t: string) {
    setFollowed((f) => (f.includes(t) ? f.filter((x) => x !== t) : [...f, t]));
  }
  return (
    <section aria-label="News" data-testid="news-section">
      <h2>News</h2>
      <p>Headlines with their source and published date.</p>
      {isNonPk ? <p>BBC News has no {countryName ?? 'country-specific'} feed, so the default topic is World — choose any topic below.</p> : null}
      {topic === 'Pakistan' ? <p>BBC News has no Pakistan feed — showing top headlines instead.</p> : null}
      <div>
        <h3>Follow topics</h3>
        {TOPICS.map((t) => (
          <label key={t}>
            <input type="checkbox" checked={followed.includes(t)} onChange={() => toggleFollow(t)} /> {t}
          </label>
        ))}
        <p>Following: {followed.length === 0 ? 'none yet' : followed.join(', ')}</p>
      </div>
      <label>
        Topic
        <select value={topic} onChange={(e) => setTopic(e.target.value)}>
          {TOPICS.map((t) => (<option key={t} value={t}>{t}</option>))}
        </select>
      </label>
      <ReadPanel
        key={topic}
        userEmail={userEmail} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title={`Headlines — ${topic}`} testId="news-headlines"
        url={`/news?topic=${encodeURIComponent(topic)}`} listKey="headlines"
        emptyText="No headlines right now — the news service may be unavailable."
        renderItem={(a: any) => `${a.title} — BBC News${a.publishedAt ? ` — ${a.publishedAt}` : ''}${a.link ? ` — ${a.link}` : ''}`}
      />
    </section>
  );
}

export default NewsSection;
