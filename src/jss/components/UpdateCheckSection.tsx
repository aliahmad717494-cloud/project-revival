// @ts-nocheck
/**
 * Update check — client-side "Update available" prompt (§AH Stream 5,
 * 20 Nov 2026).
 *
 * On login the app fetches the updates manifest (GET /api/v1/updates)
 * and compares it with the versions this device last saw (kept in
 * localStorage — device-local only, never sent anywhere):
 * - Registry version newer than last seen -> "Update available":
 *   the Admin Panel published something. "Load new features"
 *   re-fetches the custom commands + registry (via
 *   onRefreshFeatures, wired by App.tsx) so the new feature works
 *   at once, without a restart. "Later" dismisses until the NEXT
 *   version bump. First sighting adopts the current version silently
 *   (no banner for content that predates this device).
 * - APK build newer than last seen (different SHA-256) -> an APK
 *   banner with the REAL download URL from the manifest. The APK
 *   sync path is the same manifest: the APK is the same web app, so
 *   it fetches the same endpoint on next sign-in and offers the new
 *   APK download from there. When the manifest says the download
 *   link expired, the banner says so honestly instead of offering a
 *   dead link. When no APK is recorded at all, no APK banner appears.
 * A failed fetch renders nothing — never a false "up to date".
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { readBody, type SectionProps } from './_shared/SectionKit';

export const UPDATE_REGISTRY_VERSION_KEY = 'jss-last-registry-version';
export const UPDATE_APK_SHA_KEY = 'jss-last-apk-sha256';

export interface UpdatesApk {
  available: boolean;
  fileName?: string | null;
  buildDate?: string | null;
  sha256?: string | null;
  sizeDisplay?: string | null;
  downloadUrl?: string | null;
  downloadExpires?: string | null;
  downloadExpired?: boolean;
  isKnownOldBuild?: boolean;
  note?: string | null;
}

export interface UpdatesManifest {
  app?: { name?: string; version?: string | null };
  registryVersion?: number;
  features?: { livePackages?: number; totalPackages?: number; totalFeatures?: number };
  apk?: UpdatesApk;
  changelog?: Array<{ at?: number | null; kind?: string; title?: string; detail?: string }>;
}

/** True when the registry has moved past the version this device last saw. First sighting (null) adopts silently — no banner. */
export function shouldShowFeatureUpdate(storedVersion: string | null, currentVersion: number): boolean {
  if (storedVersion === null) return false;
  const n = Number.parseInt(storedVersion, 10);
  if (!Number.isInteger(n)) return false;
  return currentVersion > n;
}

/** True when the manifest's APK build differs from the one this device last saw. First sighting (null) adopts silently — no banner. */
export function shouldShowApkUpdate(storedSha: string | null, apk: UpdatesApk | null | undefined): boolean {
  if (!apk || !apk.available || !apk.sha256) return false;
  if (storedSha === null) return false;
  return storedSha !== apk.sha256;
}

export interface UpdateCheckSectionProps extends SectionProps {
  /** Called when the user taps "Load new features" — App re-fetches custom commands + registry. */
  onRefreshFeatures?: () => void | Promise<void>;
  /** Storage seam (defaults to localStorage, guarded). Tests inject a fake. */
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

function safeStorage(fallback: Pick<Storage, 'getItem' | 'setItem'> | null | undefined): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (fallback !== undefined) return fallback;
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch {
    return null;
  }
  return null;
}

export function UpdateCheckSection({ baseUrl = getApiBaseUrl(), fetchFn, skipInitialLoad = false, onRefreshFeatures, storage }: UpdateCheckSectionProps) {
  const [featureVersion, setFeatureVersion] = useState<number | null>(null);
  const [apk, setApk] = useState<UpdatesApk | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    try {
      const res = await doFetch(`${baseUrl}/updates`, { credentials: 'same-origin' });
      const body = (await readBody(res)) as UpdatesManifest | null;
      if (!res.ok || !body || typeof body !== 'object') return;
      const store = safeStorage(storage);
      const currentVersion = typeof body.registryVersion === 'number' ? body.registryVersion : 0;
      const storedVersion = store?.getItem(UPDATE_REGISTRY_VERSION_KEY) ?? null;
      if (storedVersion === null) {
        store?.setItem(UPDATE_REGISTRY_VERSION_KEY, String(currentVersion));
      } else if (shouldShowFeatureUpdate(storedVersion, currentVersion)) {
        setFeatureVersion(currentVersion);
      }
      const apkInfo = body.apk ?? null;
      if (apkInfo && apkInfo.available && apkInfo.sha256) {
        const storedSha = store?.getItem(UPDATE_APK_SHA_KEY) ?? null;
        if (storedSha === null) {
          store?.setItem(UPDATE_APK_SHA_KEY, apkInfo.sha256);
        } else if (shouldShowApkUpdate(storedSha, apkInfo)) {
          setApk(apkInfo);
        }
      }
    } catch {
      // A failed update check renders nothing — never a false "up to date".
    }
  }, [baseUrl, fetchFn, storage]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function loadNewFeatures() {
    const store = safeStorage(storage);
    setRefreshing(true);
    setRefreshError(null);
    try {
      await onRefreshFeatures?.();
      if (featureVersion !== null) store?.setItem(UPDATE_REGISTRY_VERSION_KEY, String(featureVersion));
      setFeatureVersion(null);
    } catch {
      setRefreshError('New features could not be loaded — try again, or restart the app.');
    } finally {
      setRefreshing(false);
    }
  }

  function dismissFeatures() {
    const store = safeStorage(storage);
    if (featureVersion !== null) store?.setItem(UPDATE_REGISTRY_VERSION_KEY, String(featureVersion));
    setFeatureVersion(null);
  }

  function dismissApk() {
    const store = safeStorage(storage);
    if (apk?.sha256) store?.setItem(UPDATE_APK_SHA_KEY, apk.sha256);
    setApk(null);
  }

  if (featureVersion === null && apk === null) return null;

  return (
    <section aria-label="Update available">
      {featureVersion !== null ? (
        <div>
          <p>
            <strong>Update available</strong> — new features (registry v{featureVersion}).
          </p>
          {refreshError ? <p role="alert">{refreshError}</p> : null}
          <button type="button" onClick={() => void loadNewFeatures()} disabled={refreshing}>
            {refreshing ? 'Loading…' : 'Load new features'}
          </button>
          <button type="button" onClick={dismissFeatures}>
            Later
          </button>
        </div>
      ) : null}
      {apk !== null ? (
        <div>
          <p>
            <strong>New APK available</strong> — build {apk.buildDate ?? 'unknown'}
            {apk.sizeDisplay ? ` (${apk.sizeDisplay})` : ''}.
            {apk.isKnownOldBuild ? ' This is the known older build.' : ''}
          </p>
          {apk.downloadExpired ? (
            <p>The APK download link has expired — ask the admin for a fresh link.</p>
          ) : apk.downloadUrl ? (
            <p>
              <a href={apk.downloadUrl}>Download the new APK</a>
              {apk.downloadExpires ? ` (link expires ${apk.downloadExpires})` : ''}
            </p>
          ) : (
            <p>No download link is recorded for this build — ask the admin.</p>
          )}
          <button type="button" onClick={dismissApk}>
            I updated
          </button>
          <button type="button" onClick={dismissApk}>
            Later
          </button>
        </div>
      ) : null}
    </section>
  );
}

export default UpdateCheckSection;
