// @ts-nocheck
/**
 * Uploaded features — client list (§AH Stream 5, 20 Nov 2026).
 *
 * Reads the LIVE feature registry (GET /api/v1/feature-registry)
 * at login and lists the uploaded packages that are live for THIS
 * user (per-client overrides respected — the endpoint filters).
 * The voice path itself is the existing custom-command load in
 * App.tsx; this section is the visible "what's new for you" list:
 * name, what it does, a trigger phrase to try, and which existing
 * tools it uses. Renders nothing when no uploaded feature is live
 * for this user, and an honest note (never invented features) when
 * the registry cannot be reached.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, readBody, type SectionProps } from './_shared/SectionKit';

export interface RegistryPackageIntent {
  phrases: string[];
  replies: { en?: string; ur?: string; roman?: string };
}

export interface RegistryPackage {
  id: string;
  name: string;
  category: string;
  description: string;
  version: string;
  gateKey: string | null;
  actions: string[];
  icon: string | null;
  panel: { title: string; body: string; placement: string; order: number } | null;
  intents: RegistryPackageIntent[];
  assets: Array<{ name: string; mime: string; size: number }>;
  installedAt: number;
  live: boolean;
  enabledForUser: boolean | null;
}

export interface RegistryTool {
  id: string;
  label: string;
  enforced: boolean;
}

export interface UploadedFeaturesSectionProps extends SectionProps {
  /** Bump to re-fetch the registry (App bumps it after an update check refresh). */
  refreshKey?: number;
}

/** The reply the voice path actually speaks for one intent (Roman first, then English, then Urdu). */
export function voiceReplyForDisplay(intent: RegistryPackageIntent): string {
  return intent.replies.roman ?? intent.replies.en ?? intent.replies.ur ?? '';
}

export function UploadedFeaturesSection({ baseUrl = getApiBaseUrl(), fetchFn, skipInitialLoad = false, refreshKey = 0 }: UploadedFeaturesSectionProps) {
  const [packages, setPackages] = useState<RegistryPackage[]>([]);
  const [tools, setTools] = useState<RegistryTool[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/feature-registry`, { credentials: 'same-origin' });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError('New features could not be loaded — voice still works.');
        return;
      }
      setPackages(Array.isArray(body?.packages) ? body.packages : []);
      setTools(Array.isArray(body?.tools) ? body.tools : []);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad, refreshKey]);

  if (loading && packages.length === 0 && !error) return null;
  if (error) {
    return (
      <section aria-label="New features">
        <p>{error}</p>
      </section>
    );
  }
  if (packages.length === 0) return null;

  const toolLabel = (id: string) => tools.find((t) => t.id === id)?.label ?? id;

  return (
    <section aria-label="New features">
      <h3>New features — live</h3>
      <p>
        Say a trigger phrase and JSS answers with the reply the admin wrote.
      </p>
      <ul>
        {packages.map((pkg) => {
          const first = pkg.intents[0];
          return (
            <li key={pkg.id}>
              <strong>{pkg.name}</strong> <small>({pkg.category} · v{pkg.version})</small>
              {pkg.description ? <p>{pkg.description}</p> : null}
              {first && first.phrases.length > 0 ? <p>Try saying: “{first.phrases[0]}”</p> : null}
              {first ? <p>{voiceReplyForDisplay(first)}</p> : null}
              {pkg.actions.length > 0 ? <p>Uses: {pkg.actions.map(toolLabel).join(', ')}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default UploadedFeaturesSection;
