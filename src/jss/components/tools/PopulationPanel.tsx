// @ts-nocheck
/**
 * #99 World Population Counter panel — shows the UN's PUBLISHED
 * ESTIMATE, never a live number. There is no free live
 * world-population feed and no paid API, so no ticking counter is
 * shown: a ticking number would be invented. Source and as-of date
 * are shown next to the figure, in the panel and in the voice reply.
 *
 * Stage C5: viewing the figure is the tool's use, so it passes
 * through the S6 on-device Free-plan gate (tool_population, 10/day)
 * once per visit — the same local-gate pattern as the other S6
 * panels. A Free user who has used it up for the day sees the limit
 * message instead of the figure.
 */
import { useEffect, useRef, useState } from 'react';
import { getWorldPopulationFigure } from '../../modules/tools-s6/population';
import { gateBlockedMessage, reserveToolUse, toolGateLimitMessage } from '../../modules/tools-s6/gate';

export function PopulationPanel() {
  const fig = getWorldPopulationFigure();
  const countedRef = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  useEffect(() => {
    if (countedRef.current) return;
    countedRef.current = true;
    const gate = reserveToolUse('tool_population');
    if (!gate.allowed) { setBlocked(true); setBlockedMessage(gateBlockedMessage(gate, 'World Population Counter')); }
  }, []);
  if (blocked) {
    return (
      <section aria-label="World Population Counter" data-testid="population-panel">
        <h2>World Population Counter</h2>
        <p role="alert">{blockedMessage ?? toolGateLimitMessage('World Population Counter', 10)}</p>
      </section>
    );
  }
  return (
    <section aria-label="World Population Counter" data-testid="population-panel">
      <h2>World Population Counter</h2>
      <p>Estimated world population: <strong>{fig.estimate.toLocaleString('en-US')}</strong></p>
      <p>This is a published estimate, not a live count. As of {fig.asOfLabel}. Source: {fig.source}.</p>
      <p><a href={fig.sourceUrl} target="_blank" rel="noreferrer">UN News — World Population Prospects 2024</a></p>
      <p>No live counter is shown because there is no free live feed — a ticking number would be made up.</p>
    </section>
  );
}

export default PopulationPanel;
