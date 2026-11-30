// @ts-nocheck
/**
 * #92 Shopping List panel — on-device only (localStorage, this
 * device only). No server sync, no store integration: items are
 * what the user typed, nothing is ordered or bought from here.
 * Adds and check-offs count against the on-device Free gate
 * (10/day per feature); see src/modules/tools-s6/gate.ts.
 */
import { useState } from 'react';
import { listShopping, addShoppingItem, checkShoppingItem, clearCheckedShopping, type ShoppingItem } from '../../modules/tools-s6/stores';
import { gateBlockedMessage, reserveToolUse } from '../../modules/tools-s6/gate';

export function ShoppingPanel() {
  const [items, setItems] = useState<ShoppingItem[]>(() => listShopping());
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = () => setItems(listShopping());

  const onAdd = () => {
    if (!name.trim()) return;
    const gate = reserveToolUse('tool_shopping');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Shopping List')); return; }
    addShoppingItem(name, qty || null);
    setName(''); setQty(''); setNotice('');
    refresh();
  };

  const onCheck = (id: string) => {
    const gate = reserveToolUse('tool_shopping');
    if (!gate.allowed) { setNotice(gateBlockedMessage(gate, 'Shopping List')); return; }
    checkShoppingItem(id);
    refresh();
  };

  const open = items.filter((s) => !s.done);
  const checked = items.filter((s) => s.done);
  return (
    <section aria-label="Shopping List" data-testid="shopping-panel">
      <h2>Shopping List</h2>
      <p>Your on-device shopping list — saved on this device only.</p>
      {notice ? <p role="alert">{notice}</p> : null}
      <div>
        <label>Item <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Atta" /></label>
        <label>Quantity <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 5 kg (optional)" /></label>
        <button type="button" onClick={onAdd}>Add item</button>
      </div>
      {open.length === 0 ? <p>Your shopping list is empty.</p> : (
        <ul>
          {open.map((s) => (
            <li key={s.id}>{s.name}{s.qty ? ` (${s.qty})` : ''} <button type="button" onClick={() => onCheck(s.id)}>Bought</button></li>
          ))}
        </ul>
      )}
      {checked.length > 0 ? (
        <div>
          <p>Bought ({checked.length}): {checked.map((s) => s.name).join(', ')}</p>
          <button type="button" onClick={() => { clearCheckedShopping(); refresh(); }}>Clear bought items</button>
        </div>
      ) : null}
    </section>
  );
}

export default ShoppingPanel;
