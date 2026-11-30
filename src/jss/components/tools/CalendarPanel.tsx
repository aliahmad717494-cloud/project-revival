// @ts-nocheck
/**
 * #97 Calendar Planner panel — the ON-DEVICE planner (localStorage,
 * this device only). "Add calendar event" by voice stays TXS-backed
 * (create_calendar_event); this panel manages the local plan list,
 * and voice can read it back (“what is on my calendar today?”).
 * Adds and deletes count against the on-device Free gate
 * (10/day per feature).
 */
import { useState } from 'react';
import { listPlanEvents, addPlanEvent, deletePlanEvent, upcomingPlanEvents, dayString, type PlanEvent } from '../../modules/tools-s6/stores';
import { gateBlockedMessage, reserveToolUse } from '../../modules/tools-s6/gate';

export function CalendarPanel() {
  const [events, setEvents] = useState<PlanEvent[]>(() => listPlanEvents());
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => dayString(new Date()));
  const [time, setTime] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = () => setEvents(listPlanEvents());
  const upcoming = upcomingPlanEvents(dayString(new Date()), 10);

  const onAdd = () => {
    if (!title.trim() || !date) { setNotice('Enter a title and a date.'); return; }
    const gate = reserveToolUse('tool_calendar');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Calendar Planner')); return; }
    const ev = addPlanEvent(title, date, time || null);
    if (!ev) { setNotice('Enter a valid date (YYYY-MM-DD).'); return; }
    setTitle(''); setTime(''); setNotice('');
    refresh();
  };

  return (
    <section aria-label="Calendar Planner" data-testid="calendar-panel">
      <h2>Calendar Planner</h2>
      <p>Your on-device planner — saved on this device only.</p>
      {notice ? <p role="alert">{notice}</p> : null}
      <div>
        <label>Plan <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Doctor appointment" /></label>
        <label>Date <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Time <input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <button type="button" onClick={onAdd}>Add plan</button>
      </div>
      {upcoming.length === 0 ? <p>Nothing planned in the next 10 events.</p> : (
        <ul>
          {upcoming.map((e) => (
            <li key={e.id}>{e.date}{e.time ? ` ${e.time}` : ''} — {e.title} <button type="button" onClick={() => { deletePlanEvent(e.id); refresh(); }}>Delete</button></li>
          ))}
        </ul>
      )}
      {events.length > upcoming.length ? <p>Showing the next {upcoming.length} of {events.length} plans.</p> : null}
    </section>
  );
}

export default CalendarPanel;
