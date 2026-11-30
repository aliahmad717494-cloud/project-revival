// @ts-nocheck
/**
 * #100 Decision Maker panel — a REAL uniform random pick
 * (crypto.getRandomValues, rejection sampling — see
 * src/modules/tools-s6/decision.ts). No weighting, no memory:
 * every option has the same chance and the panel says so. Picks
 * count against the on-device Free gate (10/day per feature).
 */
import { useState } from 'react';
import { pickRandomOption } from '../../modules/tools-s6/decision';
import { gateBlockedMessage, reserveToolUse } from '../../modules/tools-s6/gate';

export function DecisionPanel() {
  const [text, setText] = useState('');
  const [result, setResult] = useState('');
  const [notice, setNotice] = useState('');

  const onPick = () => {
    const options = [...new Set(text.split('\n').map((o) => o.trim()).filter(Boolean))];
    if (options.length < 2) { setNotice('Enter at least two options, one per line.'); return; }
    const gate = reserveToolUse('tool_decision');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Decision Maker')); return; }
    const choice = pickRandomOption(options);
    setResult(choice ?? '');
    setNotice('');
  };

  return (
    <section aria-label="Decision Maker" data-testid="decision-panel">
      <h2>Decision Maker</h2>
      <p>Enter the options, one per line — every option has exactly the same chance.</p>
      {notice ? <p role="alert">{notice}</p> : null}
      <div>
        <label>Options (one per line)
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={'Tea\nCoffee'} rows={4} />
        </label>
        <button type="button" onClick={onPick}>Pick one for me</button>
      </div>
      {result ? <p>Picked: <strong>{result}</strong></p> : null}
    </section>
  );
}

export default DecisionPanel;
