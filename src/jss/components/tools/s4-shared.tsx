// @ts-nocheck
/**
 * Tools §AG Stream 4 — shared panel helpers.
 *
 * `useToolGate` reserves one Free-plan use through reserveToolUse (server
 * first, local fallback) and returns a `reserve(gateKey)` the panel must
 * await BEFORE running a tool. A blocked verdict stops the tool and shows
 * the limit message — the tool never runs past its limit.
 */
import { useState, type ReactNode } from 'react';
import type { SectionProps } from '../_shared/SectionKit';
import { getApiBaseUrl } from '../../modules/config';
import { reserveToolUse } from '../../modules/tools-s4/free-gate-client';
import {
  featureVisibilityMessage, fetchVisibleFeaturesSnapshot, resolveFeatureVisibility,
} from './s3-shared';

/** Readable label for a tool_* gate key ("tool_qr_scanner" → "Qr scanner"). */
function labelForGateKey(gateKey: string): string {
  const words = gateKey.replace(/^tool_/, '').split('_').filter(Boolean);
  if (words.length === 0) return gateKey;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export function useToolGate(props: SectionProps) {
  const [gateMessage, setGateMessage] = useState<string | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  // D2 (item 1): visibility verdict, kept so the panel can render the
  // honest disabled state without running the tool first.
  const [visibilityMessage, setVisibilityMessage] = useState<string | null>(null);

  async function reserve(gateKey: string): Promise<boolean> {
    setGateBusy(true);
    setGateMessage(null);
    try {
      // Visibility blocks first: a hidden tool never runs and never
      // burns a Free-plan use. A failed fetch never blocks — the
      // server remains the enforcement point for server-backed tools.
      const fetchFn = props.fetchFn ?? globalThis.fetch;
      const base = props.baseUrl ?? getApiBaseUrl();
      const snapshot = await fetchVisibleFeaturesSnapshot(fetchFn, base);
      if (snapshot) {
        const check = resolveFeatureVisibility(gateKey, snapshot);
        if (check.blocked) {
          const msg = featureVisibilityMessage(labelForGateKey(gateKey));
          setVisibilityMessage(msg);
          setGateMessage(msg);
          return false;
        }
        setVisibilityMessage(null);
      }
      const verdict = await reserveToolUse(gateKey, {
        fetchFn: props.fetchFn,
        baseUrl: props.baseUrl,
        csrfToken: props.csrfToken,
        userEmail: props.userEmail ?? null,
      });
      if (!verdict.allowed) {
        setGateMessage(verdict.message);
        return false;
      }
      return true;
    } finally {
      setGateBusy(false);
    }
  }

  return { gateMessage, setGateMessage, gateBusy, reserve, visibilityBlocked: visibilityMessage !== null, visibilityMessage };
}

/** Consistent card shell for one tool: name, honest limit, content. */
export function ToolCard({ title, limit, children }: { title: string; limit: string; children: ReactNode }) {
  return (
    <section style={{ border: '1px solid var(--hatch-widget-border, #ddd)', borderRadius: 10, padding: 12, marginBottom: 12 }}>
      <h3 style={{ margin: '0 0 4px' }}>{title}</h3>
      <p style={{ margin: '0 0 10px', fontSize: 12, opacity: 0.75 }}>{limit}</p>
      {children}
    </section>
  );
}

export function ToolError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p role="alert" style={{ color: '#b00020' }}>{message}</p>;
}
