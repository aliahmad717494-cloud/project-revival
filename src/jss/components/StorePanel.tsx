// @ts-nocheck
/**
 * Store panel — L1 Store / E-commerce (Big round, Worker A, 18 Nov 2026;
 * backlog §L L1).
 *
 * Client: search + browse + order. Only products the ADMIN added are
 * ever shown — there is NO online search, NO API, NO Google/AI search
 * for products. An order is a confirmation handoff only — no payment
 * is taken (payment stays honestly unavailable until a provider is
 * configured).
 *
 * Admin (isAdmin): add / edit / delete products (name, price in PKR,
 * photo, description, category, stock) + see all orders and confirm
 * or cancel the handoff.
 *
 * The store starts EMPTY — the empty state says so honestly, never
 * invents products.
 *
 * Server contract (server/lib/store-books-routes.js):
 *   GET  /api/v1/store/products?q=…     client search / browse
 *   POST /api/v1/store/orders           { productId, quantity?, note? }
 *   GET  /api/v1/store/orders           own orders
 *   GET  /api/v1/admin/store/products   admin list
 *   POST /api/v1/admin/store/products   admin add
 *   PUT  /api/v1/admin/store/products/:id
 *   DELETE /api/v1/admin/store/products/:id
 *   GET  /api/v1/admin/store/orders     all orders
 *   PUT  /api/v1/admin/store/orders/:id { status: 'confirmed' | 'cancelled' }
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';
import { formatConvertedPkr } from '../modules/currency/country-currency';

export interface StoreProduct {
  id: string;
  name: string;
  price: number;
  photo: string | null;
  description: string | null;
  category: string | null;
  stock: number;
  /** P6 gaps (c): converted local price (server, cached daily rate) — null/absent for Pakistan. */
  priceLocal?: number | null;
  localCurrency?: string | null;
}

export interface StoreOrder {
  id: string;
  userEmail: string;
  productId: string;
  productName: string;
  price: number;
  quantity: number;
  total: number;
  status: string;
  note: string | null;
  /** P6 gaps (c): converted local amounts (server, cached daily rate). */
  priceLocal?: number | null;
  totalLocal?: number | null;
  localCurrency?: string | null;
}

export interface StorePanelProps extends SectionProps {
  /** Admin mode: product add/edit forms + all orders. Client mode: search + order. */
  isAdmin?: boolean;
}

const EMPTY_FORM = { name: '', price: '', photo: '', description: '', category: '', stock: '0' };

export function StorePanel({
  baseUrl = getApiBaseUrl(),
  csrfToken,
  fetchFn,
  skipInitialLoad = false,
  isAdmin = false,
}: StorePanelProps) {
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  // P6 gaps (c): the server's local-currency block for this shopper
  // (null for Pakistan — prices are already PKR there).
  const [localCurrency, setLocalCurrency] = useState<any>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [orderingId, setOrderingId] = useState<string | null>(null);

  const listUrl = isAdmin ? `${baseUrl}/admin/store/products` : `${baseUrl}/store/products`;
  const ordersUrl = isAdmin ? `${baseUrl}/admin/store/orders` : `${baseUrl}/store/orders`;

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const [productsRes, ordersRes] = await Promise.all([
        doFetch(`${listUrl}?q=${encodeURIComponent(query)}`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(ordersUrl, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const productsBody = await readBody(productsRes);
      const ordersBody = await readBody(ordersRes);
      if (!productsRes.ok) {
        setError(productsBody?.error?.message ?? 'Store load nahi ho saka.');
      } else {
        setProducts(Array.isArray(productsBody?.products) ? productsBody.products : []);
        setLocalCurrency(productsBody?.localCurrency ?? null);
      }
      if (ordersRes.ok) setOrders(Array.isArray(ordersBody?.orders) ? ordersBody.orders : []);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn, listUrl, ordersUrl, query]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function saveProduct() {
    const price = Number(form.price);
    const stock = Number(form.stock);
    if (!form.name.trim()) {
      setError('Product ka naam likhain.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setError('Price aik number honi chahiye jo 0 ya us se zyada ho (PKR).');
      return;
    }
    if (!Number.isInteger(stock) || stock < 0) {
      setError('Stock aik integer hona chahiye jo 0 ya us se zyada ho.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const body = {
        name: form.name.trim(),
        price,
        photo: form.photo.trim() || null,
        description: form.description.trim() || null,
        category: form.category.trim() || null,
        stock,
      };
      const url = editingId
        ? `${baseUrl}/admin/store/products/${encodeURIComponent(editingId)}`
        : `${baseUrl}/admin/store/products`;
      const res = await doFetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: authHeaders(csrfToken, editingId ? 'PUT' : 'POST'),
        body: JSON.stringify(body),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Product save nahi ho saka.');
        return;
      }
      setForm(EMPTY_FORM);
      setEditingId(null);
      setNotice(editingId ? 'Product update ho gaya.' : 'Product add ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(false);
    }
  }

  function startEdit(p: StoreProduct) {
    setEditingId(p.id);
    setForm({
      name: p.name,
      price: String(p.price),
      photo: p.photo ?? '',
      description: p.description ?? '',
      category: p.category ?? '',
      stock: String(p.stock),
    });
    setNotice(null);
    setError(null);
  }

  async function removeProduct(id: string) {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/store/products/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Product delete nahi ho saka.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function placeOrder(product: StoreProduct) {
    setOrderingId(product.id);
    setError(null);
    setNotice(null);
    try {
      const doFetch = fetchFn ?? fetch;
      const res = await doFetch(`${baseUrl}/store/orders`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ productId: product.id, quantity: 1 }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Order nahi ho saka.');
        return;
      }
      setNotice('Order mil gaya hai — confirmation ke liye admin se rabta hoga. Koi payment nahi li gayi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setOrderingId(null);
    }
  }

  async function setOrderStatus(id: string, status: 'confirmed' | 'cancelled') {
    const doFetch = fetchFn ?? fetch;
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/admin/store/orders/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ status }),
      });
      if (res.ok) await load();
      else setError((await readBody(res))?.error?.message ?? 'Order update nahi ho saka.');
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  return (
    <section aria-label="Store" data-testid="store-panel">
      <h2>Store</h2>
      <p>
        Sirf admin ke add kiye gaye products dikhaye jate hain — online
        search nahi hoti. Order sirf confirmation ke liye hota hai;
        koi payment nahi li jati.
      </p>
      {localCurrency?.currency ? <p>Prices are set in PKR by the admin; shown here also in {localCurrency.currency} at the cached daily rate{localCurrency?.date ? ` (${localCurrency.date})` : ''}.</p> : null}
      {localCurrency?.reason ? <p>{String(localCurrency.reason)}</p> : null}
      {loading ? <p>Loading store…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}

      <label>
        Search products
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Product, category ya description…" />
        <button type="button" onClick={() => void load()}>Search</button>
      </label>

      <h3>{isAdmin ? 'Products (admin)' : 'Products'}</h3>
      {products.length === 0 && !loading ? (
        <p>Store abhi khali hai — admin ne abhi koi product add nahi kiya.</p>
      ) : null}
      <ul>
        {products.map((p) => (
          <li key={p.id}>
            {p.photo ? <img src={p.photo} alt={p.name} width={64} /> : null}
            <strong>{p.name}</strong>
            {p.category ? ` — ${p.category}` : ''}
            {' — '}{formatConvertedPkr(p.price, { local: p.priceLocal, localCurrency: p.localCurrency })}
            {p.description ? ` — ${p.description}` : ''}
            {` — stock: ${p.stock}`}
            {isAdmin ? (
              <>
                {' '}
                <button type="button" onClick={() => startEdit(p)}>Edit</button>
                {' '}
                <button type="button" onClick={() => void removeProduct(p.id)}>Delete</button>
              </>
            ) : (
              <>
                {' '}
                <button type="button" onClick={() => void placeOrder(p)} disabled={orderingId === p.id || p.stock <= 0}>
                  {p.stock <= 0 ? 'Out of stock' : orderingId === p.id ? 'Ordering…' : 'Order'}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      {isAdmin ? (
        <div>
          <h3>{editingId ? 'Edit product' : 'Add a product'}</h3>
          <label>
            Name
            <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Product ka naam" />
          </label>
          <label>
            Price (PKR)
            <input type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="1000" />
          </label>
          <label>
            Photo (URL)
            <input type="text" value={form.photo} onChange={(e) => setForm({ ...form, photo: e.target.value })} placeholder="https://… (optional)" />
          </label>
          <label>
            Description
            <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description (optional)" />
          </label>
          <label>
            Category
            <input type="text" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Category (optional)" />
          </label>
          <label>
            Stock
            <input type="number" min="0" step="1" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
          </label>
          <button type="button" onClick={() => void saveProduct()} disabled={saving}>
            {saving ? 'Saving…' : editingId ? 'Update product' : 'Add product'}
          </button>
          {editingId ? (
            <button type="button" onClick={() => { setEditingId(null); setForm(EMPTY_FORM); }}>Cancel edit</button>
          ) : null}
        </div>
      ) : null}

      <h3>{isAdmin ? 'All orders' : 'My orders'}</h3>
      {orders.length === 0 && !loading ? <p>Koi order nahi hai.</p> : null}
      <ul>
        {orders.map((o) => (
          <li key={o.id}>
            {o.productName} × {o.quantity} — {formatConvertedPkr(o.total, { local: o.totalLocal, localCurrency: o.localCurrency })} — {o.status}
            {isAdmin && o.status === 'pending-confirmation' ? (
              <>
                {' '}
                <button type="button" onClick={() => void setOrderStatus(o.id, 'confirmed')}>Confirm</button>
                {' '}
                <button type="button" onClick={() => void setOrderStatus(o.id, 'cancelled')}>Cancel</button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      <p>Payment abhi available nahi hai — koi payment provider configure nahi hua.</p>
    </section>
  );
}

export default StorePanel;
