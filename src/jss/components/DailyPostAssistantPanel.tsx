// @ts-nocheck
/**
 * DailyPostAssistantPanel — "Aaj main kya post karoon?" (backlog §U,
 * 19 Nov 2026 — Ali approved).
 *
 * The agent (a) RESEARCHES related content with real Tavily search
 * (encrypted key), (b) gives verified image URLs the client can
 * download, (c) PREPARES the post (extractive caption + researched
 * hashtags — nothing invented), (d) gives a ready IMAGE PROMPT to
 * paste into ChatGPT (or any AI image tool) for a custom image,
 * (e) the client COPIES the caption and pastes it on their social
 * media — or saves the prepared post as a WhatsApp post (one-tap
 * flow) / hands the finished post to the uploads flow for direct
 * upload via the free platform APIs.
 *
 * Server contract (server/lib/social-routes.js):
 *   POST /api/v1/social/daily-post  { topic?, saveTo? }
 */
import { useCallback, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface DailyPostSuggestion {
  ok: boolean;
  topic: string;
  researched: boolean;
  research: { title: string; url: string; snippet: string }[];
  images: { url: string; description: string; verified: boolean }[];
  caption: string;
  hashtags: { tag: string; source: string }[];
  hashtagNote: string;
  imagePrompt: string;
  whatsappPost: { id: string; status: string; statusLabel: string } | null;
  saveNote: string;
  note: string;
  copyNote: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function DailyPostAssistantPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: SectionProps) {
  void skipInitialLoad;
  const [topic, setTopic] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<DailyPostSuggestion | null>(null);
  const [saveToWhatsapp, setSaveToWhatsapp] = useState(false);
  const [targetType, setTargetType] = useState('group');
  const [targetName, setTargetName] = useState('');
  const [scheduleKind, setScheduleKind] = useState('once');
  const [scheduledAtLocal, setScheduledAtLocal] = useState('');
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [weekday, setWeekday] = useState('1');

  const suggest = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    setNotice(null);
    const body: Record<string, unknown> = { topic: topic.trim() || undefined };
    if (saveToWhatsapp) {
      if (!targetName.trim()) {
        setError('WhatsApp post banane ke liye group/channel ka naam likhain.');
        setLoading(false);
        return;
      }
      const saveTo: Record<string, unknown> = {
        targetType,
        targetName: targetName.trim(),
        scheduleKind,
      };
      if (scheduleKind === 'once') {
        if (!scheduledAtLocal) {
          setError('Ek dafa wali post ke liye date aur waqt chunein.');
          setLoading(false);
          return;
        }
        const ms = new Date(scheduledAtLocal).getTime();
        if (!Number.isFinite(ms)) {
          setError('Date aur waqt theek nahi hai — dobara chunein.');
          setLoading(false);
          return;
        }
        saveTo.scheduledAt = ms;
      } else {
        saveTo.timeOfDay = timeOfDay;
        if (scheduleKind === 'weekly') saveTo.weekday = Number(weekday);
      }
      body.saveTo = saveTo;
    }
    try {
      const res = await doFetch(`${baseUrl}/social/daily-post`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify(body),
      });
      const data = await readBody(res);
      if (!res.ok || data?.ok === false) {
        if (data && typeof data === 'object' && 'imagePrompt' in data) {
          // Research failed but the assistant still answered honestly
          // (image prompt + note, no invented caption).
          setResult(data as DailyPostSuggestion);
          setNotice(data.note ?? 'Research fail hui — caption invent nahi ki gayi.');
        } else {
          setError(data?.error?.message ?? `Daily Post Assistant jawab nahi de saka (server answered ${res.status}).`);
        }
        return;
      }
      setResult(data as DailyPostSuggestion);
      if (data?.whatsappPost) setNotice(data.saveNote ?? 'WhatsApp post ban gayi.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn, topic, saveToWhatsapp, targetType, targetName, scheduleKind, scheduledAtLocal, timeOfDay, weekday]);

  async function copyText(value: string, label: string) {
    try {
      const clipboard = (navigator as Navigator & { clipboard?: { writeText: (t: string) => Promise<void> } }).clipboard;
      if (clipboard?.writeText) {
        await clipboard.writeText(value);
        setNotice(`${label} copy ho gaya — apni social media par paste karain.`);
        return;
      }
      throw new Error('no clipboard');
    } catch {
      setNotice(`${label} copy nahi ho saka — text select kar ke khud copy karain.`);
    }
  }

  return (
    <section className="social-section" data-testid="daily-post-assistant-panel">
      <h3>Daily Post Assistant — aaj kya post karoon?</h3>
      <p className="privacy-note">
        Topic likhain — agent real research kare ga, caption + hashtags tayyar kare ga.
      </p>
      {error && <p className="error-text" role="alert">{error}</p>}
      {notice && <p className="notice-text" role="status">{notice}</p>}

      <div className="field-group">
        <label className="field">
          <span>Topic (khali chhorain to &ldquo;Salam — daily greeting&rdquo;)</span>
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Salam, Islamic reminder, business offer"
            maxLength={200}
          />
        </label>
        <label className="field">
          <span>
            <input type="checkbox" checked={saveToWhatsapp} onChange={(e) => setSaveToWhatsapp(e.target.checked)} />{' '}
            WhatsApp post bhi banayen (group/channel, aik tap flow)
          </span>
        </label>
        {saveToWhatsapp && (
          <>
            <label className="field">
              <span>Target — group ya channel</span>
              <select value={targetType} onChange={(e) => setTargetType(e.target.value)}>
                <option value="group">Group</option>
                <option value="channel">Channel</option>
              </select>
            </label>
            <label className="field">
              <span>Group / channel ka naam</span>
              <input
                type="text"
                value={targetName}
                onChange={(e) => setTargetName(e.target.value)}
                placeholder="e.g. Family Group"
                maxLength={120}
              />
            </label>
            <label className="field">
              <span>Schedule</span>
              <select value={scheduleKind} onChange={(e) => setScheduleKind(e.target.value)}>
                <option value="once">Ek dafa</option>
                <option value="daily">Rozana</option>
                <option value="weekly">Haftawar</option>
              </select>
            </label>
            {scheduleKind === 'once' && (
              <label className="field">
                <span>Date aur waqt</span>
                <input type="datetime-local" value={scheduledAtLocal} onChange={(e) => setScheduledAtLocal(e.target.value)} />
              </label>
            )}
            {scheduleKind !== 'once' && (
              <label className="field">
                <span>Waqt (rozana / haftawar)</span>
                <input type="time" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value)} />
              </label>
            )}
            {scheduleKind === 'weekly' && (
              <label className="field">
                <span>Din</span>
                <select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
                  {WEEKDAYS.map((day, i) => (
                    <option key={day} value={String(i)}>{day}</option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <button type="button" onClick={() => void suggest()} disabled={loading}>
          {loading ? 'Research ho rahi hai…' : 'Aaj kya post karoon?'}
        </button>
      </div>

      {result && (
        <div className="daily-post-result">
          <p className="privacy-note">{result.note}</p>
          {result.researched && result.research.length > 0 && (
            <div>
              <h4>Research (real — Tavily)</h4>
              <ul>
                {result.research.map((r) => (
                  <li key={r.url}>
                    <a href={r.url} target="_blank" rel="noreferrer">{r.title || r.url}</a>
                    {r.snippet ? <p>{r.snippet}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.images.length > 0 && (
            <div>
              <h4>Images (verified — download karain)</h4>
              <ul>
                {result.images.map((img) => (
                  <li key={img.url}>
                    <a href={img.url} target="_blank" rel="noreferrer">{img.description || img.url}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.caption && (
            <div>
              <h4>Caption (suggestion — apne alfaz mein badal sakte hain)</h4>
              <p>{result.caption}</p>
              <button type="button" onClick={() => void copyText(result.caption, 'Caption')}>Caption copy karain</button>
            </div>
          )}
          {result.hashtags.length > 0 && (
            <div>
              <h4>Hashtags (researched)</h4>
              <p>{result.hashtags.map((h) => h.tag).join(' ')}</p>
            </div>
          )}
          <div>
            <h4>Image prompt (ChatGPT / AI image tool mein paste karain)</h4>
            <p>{result.imagePrompt}</p>
            <button type="button" onClick={() => void copyText(result.imagePrompt, 'Image prompt')}>Image prompt copy karain</button>
          </div>
          {result.whatsappPost && (
            <p className="notice-text" role="status">
              WhatsApp post ban gayi — status: {result.whatsappPost.statusLabel}. {result.saveNote}
            </p>
          )}
          <p className="privacy-note">{result.copyNote}</p>
        </div>
      )}
    </section>
  );
}

export default DailyPostAssistantPanel;
