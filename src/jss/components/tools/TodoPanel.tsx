// @ts-nocheck
/**
 * #91 To-Do List panel — the ON-DEVICE to-do list (localStorage,
 * this device only). "Add task" by voice stays TXS-backed
 * (create_task); this panel manages the local list, and voice can
 * list / complete / clear it. Adds and completions count against
 * the on-device Free gate (10/day per feature, or the admin-set
 * limit once the server's /me/free-plan verdict is known — see
 * src/modules/tools-s6/gate.ts); the gate is per-device.
 */
import { useState } from 'react';
import { listTodos, addTodo, completeTodo, clearCompletedTodos, type TodoItem } from '../../modules/tools-s6/stores';
import { gateBlockedMessage, reserveToolUse } from '../../modules/tools-s6/gate';

export function TodoPanel() {
  const [todos, setTodos] = useState<TodoItem[]>(() => listTodos());
  const [title, setTitle] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = () => setTodos(listTodos());

  const onAdd = () => {
    if (!title.trim()) return;
    const gate = reserveToolUse('tool_todo');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'To-Do List')); return; }
    const item = addTodo(title);
    if (!item) return;
    setTitle('');
    setNotice('');
    refresh();
  };

  const onComplete = (id: string) => {
    const gate = reserveToolUse('tool_todo');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'To-Do List')); return; }
    completeTodo(id);
    setNotice('');
    refresh();
  };

  const onClear = () => {
    const gate = reserveToolUse('tool_todo');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'To-Do List')); return; }
    clearCompletedTodos();
    refresh();
  };

  const open = todos.filter((t) => !t.done);
  const done = todos.filter((t) => t.done);
  return (
    <section aria-label="To-Do List" data-testid="todo-panel">
      <h2>To-Do List</h2>
      <p>Your on-device to-do list — saved on this device only.</p>
      {notice ? <p role="alert">{notice}</p> : null}
      <div>
        <label>New to-do <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Buy milk" /></label>
        <button type="button" onClick={onAdd}>Add to-do</button>
      </div>
      {open.length === 0 ? <p>No open to-dos. Nothing to do.</p> : (
        <ul>
          {open.map((t) => (
            <li key={t.id}>{t.title} <button type="button" onClick={() => onComplete(t.id)}>Done</button></li>
          ))}
        </ul>
      )}
      {done.length > 0 ? (
        <div>
          <p>Completed ({done.length}): {done.map((t) => t.title).join(', ')}</p>
          <button type="button" onClick={onClear}>Clear completed</button>
        </div>
      ) : null}
    </section>
  );
}

export default TodoPanel;
