// @ts-nocheck
/**
 * Client subscription section (Finalization round, Worker C, 18 Nov 2026).
 *
 * Mounted in the Client Panel (SettingsPanel, section 16). Shows the
 * four plans (GET /api/v1/plans — public; Free $0 added §AD Stream 6,
 * migration v28) and the client's own plan
 * + limits (GET /api/v1/me/subscription). Checkout posts to
 * POST /api/v1/me/subscription/checkout, which honestly answers 501
 * payment_unavailable until Ali configures a payment provider — the
 * UI shows that exact message and never pretends a payment happened.
 * Plans are monthly; prices are $0 / $1 / $10 / $100, no others.
 *
 * Round §AE, Stream 5 (JSS branding on payments, app side): the
 * checkout panel carries the "JSS" text wordmark (header wordmark +
 * "Pay JSS — <method>" option labels). Logos are PENDING from Ali
 * (main logo, mic logo with "Ali" on it, app logo) — no logo is
 * invented here; the header and the payment-methods block each carry
 * a clearly-marked logo slot (data-logo-slot) that renders the "JSS"
 * text wordmark until the real file arrives. See docs/LOGO-SLOTS.md.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { SITE_DISPLAY_NAME, SITE_NAME } from '../modules/brand';
import { BACKEND_UNAVAILABLE, readBody, type SectionProps } from './_shared/SectionKit';
import { CardBody, CardContainer, CardItem } from './ThreeDCard';
import { MOTION } from '../modules/animation/motion-tokens';

export interface Plan {
  id: string;
  name: string;
  priceUsd: number;
  billingPeriod: string;
  dailyLimit: number | null;
  maxAutomations: number;
  features: string[];
  active: boolean;
}

export interface PaymentMethod {
  id: string;
  label: string;
  configured: boolean;
}

/**
 * JSS-branded payment-method option label (§AE Stream 5).
 * The raw server label ("JazzCash", "Bank card", …) is never shown
 * bare in the checkout UI — the client always sees "Pay JSS — <label>".
 * The name comes from src/modules/brand.ts (single source of truth).
 */
export function brandedPaymentMethodLabel(label: string): string {
  return `Pay ${SITE_NAME} — ${label}`;
}

export interface ClientSubscriptionSectionProps extends SectionProps {}

export function ClientSubscriptionSection({ baseUrl = getApiBaseUrl(), fetchFn, skipInitialLoad = false }: ClientSubscriptionSectionProps) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [selectedMethod, setSelectedMethod] = useState<string | null>(null);
  const [paymentInfo, setPaymentInfo] = useState<{ instructions: string; details: Record<string, string> } | null>(null);
  const [planId, setPlanId] = useState<string | null>(null);
  const [dailyLimit, setDailyLimit] = useState<number | null>(null);
  const [messagesToday, setMessagesToday] = useState<number | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [checkoutMsg, setCheckoutMsg] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const plansRes = await doFetch(`${baseUrl}/plans`);
      const plansBody = await readBody(plansRes);
      if (plansRes.ok && Array.isArray(plansBody?.plans)) setPlans(plansBody.plans);
      // [Round §AD, Stream 7] Payment methods (public list — configured
      // flag only, never the admin's payment details).
      try {
        const methodsRes = await doFetch(`${baseUrl}/payment-methods`);
        const methodsBody = await readBody(methodsRes);
        if (methodsRes.ok && Array.isArray(methodsBody?.methods)) setMethods(methodsBody.methods);
      } catch {
        setMethods([]);
      }
      const meRes = await doFetch(`${baseUrl}/me/subscription`, { credentials: 'same-origin' });
      const meBody = await readBody(meRes);
      if (meRes.ok) {
        setPlanId(meBody?.planId ?? null);
        setDailyLimit(typeof meBody?.dailyLimit === 'number' ? meBody.dailyLimit : null);
        setMessagesToday(typeof meBody?.messagesToday === 'number' ? meBody.messagesToday : null);
        setRemaining(typeof meBody?.remaining === 'number' ? meBody.remaining : null);
        setDay(meBody?.day ?? null);
      } else if (meRes.status === 401) {
        setError('Sign in to see your plan and limits.');
      } else {
        setError(meBody?.error?.message ?? `Subscription load nahi ho saka (server answered ${meRes.status}).`);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function checkout(id: string) {
    const doFetch = fetchFn ?? fetch;
    setCheckoutMsg(null);
    setPaymentInfo(null);
    setCheckingOut(id);
    try {
      const res = await doFetch(`${baseUrl}/me/subscription/checkout`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(selectedMethod ? { planId: id, paymentMethod: selectedMethod } : { planId: id }),
      });
      const body = await readBody(res);
      if (res.status === 501) {
        setCheckoutMsg(body?.error?.message ?? 'Payment is not available yet — no payment provider is configured.');
        // A configured method returns its payment details as
        // information only — never a completed payment.
        if (body?.error?.configured === true && typeof body?.error?.instructions === 'string') {
          setPaymentInfo({
            instructions: body.error.instructions,
            details: body.error.paymentDetails && typeof body.error.paymentDetails === 'object' ? body.error.paymentDetails : {},
          });
        }
      } else if (!res.ok) {
        setCheckoutMsg(body?.error?.message ?? `Checkout failed (server answered ${res.status}).`);
      } else {
        setCheckoutMsg('Subscribed.');
        await load();
      }
    } catch {
      setCheckoutMsg(BACKEND_UNAVAILABLE);
    } finally {
      setCheckingOut(null);
    }
  }

  const selectedMethodInfo = selectedMethod ? methods.find((m) => m.id === selectedMethod) ?? null : null;

  if (skipInitialLoad) return null;

  return (
    <section aria-label="Subscription plans" data-testid="client-subscription-section" className="final-fade-in">
      {/* LOGO SLOT — main logo (placed 20 Nov 2026, public/logos/jss-main-logo.png).
          The square neon mark (dark navy background) is shown small beside
          the text inside a dark rounded container; keep the data-logo-slot
          attribute and the "JSS" alt text. */}
      <div data-testid="jss-checkout-wordmark" data-logo-slot="jss-main-logo" aria-label="JSS checkout">
        <span style={{ display: 'inline-block', background: '#0a1128', borderRadius: 10, padding: 4, lineHeight: 0, verticalAlign: 'middle' }}>
          <img src="/logos/jss-main-logo.png" alt="JSS" width={40} height={40} style={{ display: 'block', borderRadius: 6 }} />
        </span>{' '}
        <span>{SITE_NAME}</span>{' '}
        <span>{SITE_DISPLAY_NAME}</span>
      </div>
      <h2>Subscription</h2>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {!loading && !error ? (
        <p>
          Your plan: <strong>{planId ? `${plans.find((p) => p.id === planId)?.name ?? planId} ($${plans.find((p) => p.id === planId)?.priceUsd ?? '?'}/month)` : 'No plan assigned yet'}</strong>
          {' — '}daily limit: <strong>{dailyLimit === null ? 'unlimited' : dailyLimit}</strong>
          {messagesToday !== null ? <> · messages today{day ? ` (${day})` : ''}: <strong>{messagesToday}</strong></> : null}
          {remaining !== null ? <> · remaining: <strong>{remaining}</strong></> : null}
        </p>
      ) : null}
      {checkoutMsg ? <p role="status">{checkoutMsg}</p> : null}
      {paymentInfo ? (
        <div>
          <p><strong>Payment details (information only — no payment has been taken):</strong> {paymentInfo.instructions}</p>
          {Object.entries(paymentInfo.details).length > 0 ? (
            <ul>
              {Object.entries(paymentInfo.details).map(([k, v]) => (
                <li key={k}>{k}: {v}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {methods.length > 0 ? (
        <div>
          <h3>Payment methods</h3>
          {/* LOGO SLOT — app logo (placed 20 Nov 2026, public/logos/jss-app-logo.png).
              The square app icon (dark navy background) is shown small inside
              a dark rounded container; keep the data-logo-slot attribute and
              the "JSS" alt text. */}
          <span data-testid="jss-app-logo-slot" data-logo-slot="jss-app-logo" aria-label="JSS app logo">
            <span style={{ display: 'inline-block', background: '#0a1128', borderRadius: 8, padding: 3, lineHeight: 0, verticalAlign: 'middle' }}>
              <img src="/logos/jss-app-logo.png" alt="JSS" width={28} height={28} style={{ display: 'block', borderRadius: 5 }} />
            </span>
          </span>
          <p>Choose how you would pay for JSS. No payment provider is integrated yet.</p>
          <ul>
            {methods.map((m) => (
              <li key={m.id}>
                <label>
                  <input type="radio" name="payment-method" value={m.id} checked={selectedMethod === m.id} onChange={() => { setSelectedMethod(m.id); setPaymentInfo(null); setCheckoutMsg(null); }} />
                  {brandedPaymentMethodLabel(m.label)} — {m.configured ? 'set up (details shown as information only at checkout)' : 'not set up yet'}
                </label>
              </li>
            ))}
          </ul>
          {selectedMethodInfo && !selectedMethodInfo.configured ? (
            <p role="status">{brandedPaymentMethodLabel(selectedMethodInfo.label)} is not set up yet — the admin has not configured this payment method, so you cannot pay with it.</p>
          ) : null}
        </div>
      ) : null}
      <ul>
        {plans.map((p) => (
          <li key={p.id}>
            {/* W4 visual-effects round (23 Nov 2026): each plan is a
                3D card (tilt + pointer highlight). The plan text and
                the Choose button inside are untouched — the button
                stays the working checkout control. */}
            <CardContainer className="plan-card-3d">
              <CardBody className="plan-card-3d-body">
                <CardItem translateZ={MOTION.cardDepthPx} className="plan-card-3d-item">
                  <div className="plan-card-content">
                    <strong>{p.name}</strong> — ${p.priceUsd}/{p.billingPeriod}
                    {' · '}daily limit: {p.dailyLimit === null ? 'unlimited' : p.dailyLimit}
                    {' · '}max automations: {p.maxAutomations}
                    {p.features.length > 0 ? <> · {p.features.join(', ')}</> : null}
                    {' '}
                    {planId === p.id
                      ? <span>(your plan)</span>
                      : <button type="button" onClick={() => void checkout(p.id)} disabled={checkingOut === p.id || (selectedMethodInfo !== null && !selectedMethodInfo.configured)}>
                        {checkingOut === p.id ? 'Checking…' : `Choose ${p.name}`}
                      </button>}
                  </div>
                </CardItem>
              </CardBody>
            </CardContainer>
          </li>
        ))}
      </ul>
      <p><small>JSS — Payment is not available yet — no payment provider is configured. Choosing a plan does not charge anything.</small></p>
    </section>
  );
}

export default ClientSubscriptionSection;
