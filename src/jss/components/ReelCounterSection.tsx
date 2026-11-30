// @ts-nocheck
/**
 * Reel counter section (Track S4, N4; panel UI owned by S4, counting
 * logic owned by S3).
 *
 * HONESTY: this counts reels YOU log in this app — it cannot see other
 * apps (TikTok, Instagram, …). S3's in-app counter logic was not ready
 * when this panel was built, so this version is local-state: totals,
 * per-topic counts, time and percentages are computed from the reels
 * logged in this session on this device. When S3 lands the shared
 * counter, this panel should read it instead (see s4-manifest.md).
 */
import { useEffect, useState } from 'react';
import type { SectionProps } from './_shared/SectionKit';

export interface ReelCounterSectionProps extends SectionProps {}

interface ReelEntry { topic: string; at: number; }

export function ReelCounterSection({ skipInitialLoad = false }: ReelCounterSectionProps) {
  const [running, setRunning] = useState(false);
  const [entries, setEntries] = useState<ReelEntry[]>([]);
  const [topic, setTopic] = useState('Entertainment');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!running || startedAt === null) return;
    const id = window.setInterval(() => setElapsedMs(Date.now() - startedAt), 1000);
    return () => window.clearInterval(id);
  }, [running, startedAt]);

  function start() {
    setRunning(true);
    setStartedAt(Date.now());
    setElapsedMs(0);
  }
  function stop() {
    setRunning(false);
  }
  function logReel() {
    if (!running) return;
    setEntries((es) => [...es, { topic, at: Date.now() }]);
  }

  const total = entries.length;
  const byTopic: Record<string, number> = {};
  for (const e of entries) byTopic[e.topic] = (byTopic[e.topic] ?? 0) + 1;
  const minutes = Math.floor(elapsedMs / 60000);
  const seconds = Math.floor((elapsedMs % 60000) / 1000);

  return (
    <section aria-label="Reel counter" data-testid="reel-counter-section">
      <h2>Reel Counter</h2>
      <p>This counts reels you log in this app — it cannot see other apps.</p>
      <p>Session: {running ? 'running' : 'stopped'} — time: {minutes}m {seconds}s</p>
      <p>Total reels logged: {total}</p>
      {!running ? (
        <button type="button" onClick={start}>Start session</button>
      ) : (
        <button type="button" onClick={stop}>Stop session</button>
      )}
      <label>
        Topic
        <select value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option>Entertainment</option>
          <option>Education</option>
          <option>Sports</option>
          <option>News</option>
          <option>Other</option>
        </select>
      </label>
      <button type="button" onClick={logReel} disabled={!running}>+1 reel</button>
      {total === 0 ? <p>No reels logged yet in this session.</p> : null}
      <h3>Per-topic counts</h3>
      <ul>
        {Object.entries(byTopic).map(([t, n]) => (
          <li key={t}>{t}: {n} ({total > 0 ? Math.round((n / total) * 100) : 0}%)</li>
        ))}
      </ul>
      {skipInitialLoad ? null : null}
    </section>
  );
}

export default ReelCounterSection;
