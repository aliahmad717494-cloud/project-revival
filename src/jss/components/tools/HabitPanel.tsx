// @ts-nocheck
/**
 * #95 Habit Tracker panel — on-device only (localStorage, this
 * device only). A habit is done at most once per day; the streak is
 * consecutive done-days ending today (or yesterday when today is
 * not done yet). Adds and completions count against the on-device
 * Free gate (10/day per feature).
 */
import { useState } from 'react';
import { listHabits, addHabit, completeHabit, deleteHabit, habitStreak, habitDoneToday, dayString, type Habit } from '../../modules/tools-s6/stores';
import { gateBlockedMessage, reserveToolUse } from '../../modules/tools-s6/gate';

export function HabitPanel() {
  const [habits, setHabits] = useState<Habit[]>(() => listHabits());
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = () => setHabits(listHabits());
  const today = dayString(new Date());

  const onAdd = () => {
    if (!name.trim()) return;
    const gate = reserveToolUse('tool_habit');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Habit Tracker')); return; }
    addHabit(name);
    setName(''); setNotice('');
    refresh();
  };

  const onComplete = (id: string) => {
    const gate = reserveToolUse('tool_habit');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Habit Tracker')); return; }
    completeHabit(id, today);
    refresh();
  };

  return (
    <section aria-label="Habit Tracker" data-testid="habit-panel">
      <h2>Habit Tracker</h2>
      <p>Your on-device habits — saved on this device only.</p>
      {notice ? <p role="alert">{notice}</p> : null}
      <div>
        <label>New habit <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Morning walk" /></label>
        <button type="button" onClick={onAdd}>Add habit</button>
      </div>
      {habits.length === 0 ? <p>No habits yet. Add one to start a streak.</p> : (
        <ul>
          {habits.map((h) => (
            <li key={h.id}>
              {h.name} — streak {habitStreak(h, today)} day(s)
              {habitDoneToday(h, today) ? ' (done today)' : (
                <span> <button type="button" onClick={() => onComplete(h.id)}>Done today</button></span>
              )}
              <span> <button type="button" onClick={() => { deleteHabit(h.id); refresh(); }}>Delete</button></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default HabitPanel;
