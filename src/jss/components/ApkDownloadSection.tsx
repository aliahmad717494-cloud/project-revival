// @ts-nocheck
/**
 * APK download section — Stream 6 (MASTER FINAL BUILD).
 *
 * Shows the Android APK download link ON the JSS website — but ONLY when a
 * real APK file actually exists at the download URL. When no APK exists,
 * it honestly says the APK is coming soon and renders NO download link.
 *
 * HONESTY RULE (binding): never render a link to an APK that does not
 * exist, never a placeholder/fake URL. The existence check is a real
 * HEAD request against the served URL (injected via `checkApk` so tests
 * can stub it without network). A failed request, a 404, or a network
 * error all mean "no APK yet" — never a link.
 *
 * APK MANAGEMENT (21 Nov 2026): the URL is loaded dynamically from the
 * APK settings (Supabase app_settings — see src/modules/apk.ts) instead
 * of a hardcoded link. Until the admin publishes through the Admin
 * Panel, the Drive fallback link serves; once the admin takes over, the
 * panel's URL is authoritative — null means "coming soon". The loader
 * is injected via `loadApkUrl` so tests can stub it without network.
 *
 * 28 Nov 2026 download release (Worker B): the available state also
 * shows the latest verified build facts (v1.8, brand.ts) with an
 * honest "file on this link right now" status line, a website-ZIP
 * download card (ZIP_DOWNLOAD_PATH, with the "not an installer" note),
 * and short Android install steps. The old "hands-free wake-up,
 * calling and silent mode" promise is removed — no APK build has
 * off-screen wake yet (§AH Stream 7). No fake progress bar: the copy
 * says the browser shows download progress.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import {
  APK_CURRENT_FILE_LABEL,
  APK_DOWNLOAD_PATH,
  APK_FILE_NAME,
  APK_LATEST_FILE_NAME,
  APK_LATEST_SHA256_SHORT,
  APK_LATEST_SIZE_BYTES,
  APK_LATEST_SIZE_DISPLAY,
  APK_LATEST_VERSION,
  APK_LATEST_VERSION_CODE,
  SITE_NAME,
  ZIP_CURRENT_FILE_LABEL,
  ZIP_DOWNLOAD_PATH,
  ZIP_FILE_NAME,
  ZIP_SHA256_SHORT,
  ZIP_SIZE_BYTES,
  ZIP_SIZE_DISPLAY,
} from '../modules/brand';
import { loadCurrentApkUrl, type ApkSupabaseClient } from '../modules/apk';
import { getSupabaseClient } from '../modules/auth/supabase-auth';

/** Minimum 44px tap target for the download links (mobile-friendly). */
const DOWNLOAD_LINK_STYLE: CSSProperties = {
  display: 'inline-block',
  minHeight: 44,
  lineHeight: '44px',
  padding: '0 16px',
};

/**
 * Short install steps for the current APK (28 Nov 2026 download
 * release): Drive warning, unknown apps, install over an earlier
 * version, Wi-Fi for ~162 MB. Promises nothing the APK does not
 * have — no hands-free wake-up, no silent mode (§AH Stream 7).
 */
const QUICK_INSTALL_STEPS: string[] = [
  'On your Android phone, open this page in Chrome and tap “Download the Android app (APK)”.',
  'When the download finishes, tap the downloaded file. If Android asks, allow “Install unknown apps” for Chrome (or the browser you used).',
  'Tap Install. Installing the new version over an earlier version keeps your data — there is no need to uninstall first.',
  'Use Wi-Fi for the download if you can: the APK is about 162 MB.',
];

export type ApkAvailability = 'checking' | 'available' | 'coming-soon';

export type ApkDownloadSectionProps = {
  /**
   * Explicit download URL — overrides the dynamic lookup (tests /
   * embedding). When absent, the URL is loaded from the APK settings
   * (Supabase app_settings, Drive fallback until the admin publishes
   * through the panel — see src/modules/apk.ts).
   */
  apkUrl?: string;
  /**
   * Loader for the current APK URL. Defaults to the real settings
   * lookup. Injectable so tests can stub it without network.
   * Resolves to null when no APK is published ("coming soon").
   */
  loadApkUrl?: () => Promise<string | null>;
  /**
   * Existence check. Defaults to a HEAD request against `apkUrl`.
   * Injectable so tests (and the parent) can prove the no-APK behaviour
   * without a server.
   */
  checkApk?: (apkUrl: string) => Promise<boolean>;
};

async function defaultCheckApk(apkUrl: string): Promise<boolean> {
  try {
    const res = await fetch(apkUrl, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

export default function ApkDownloadSection({ apkUrl, loadApkUrl, checkApk = defaultCheckApk }: ApkDownloadSectionProps) {
  const [availability, setAvailability] = useState<ApkAvailability>('checking');
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Explicit URL wins; otherwise load the current APK URL from
        // the settings (Drive fallback until the admin publishes).
        // The cast is structural, not a lie: the real Supabase client
        // satisfies the minimal ApkSupabaseClient interface the loader
        // needs (`.from('app_settings')` + storage). It is needed
        // because tsc cannot verify the full SupabaseClient generic
        // against that interface (TS2589: instantiation too deep).
        const url = apkUrl !== undefined
          ? apkUrl
          : await (loadApkUrl ?? (() => loadCurrentApkUrl(getSupabaseClient() as ApkSupabaseClient | null)))();
        if (cancelled) return;
        if (url === null) {
          // No APK published (the admin deleted it): "coming soon",
          // no link — never a fake URL.
          setAvailability('coming-soon');
          return;
        }
        setResolvedUrl(url);
        const exists = await checkApk(url);
        if (!cancelled) setAvailability(exists ? 'available' : 'coming-soon');
      } catch {
        if (!cancelled) setAvailability('coming-soon');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apkUrl, loadApkUrl, checkApk]);

  if (availability === 'checking') {
    return (
      <section aria-label="Android app download">
        <h2>Get the {SITE_NAME} Android app</h2>
        <p>Checking for the Android app download…</p>
      </section>
    );
  }

  if (availability === 'available') {
    // Honest status for the file this link serves right now. The
    // Drive fallback serves the build in APK_CURRENT_FILE_LABEL
    // (brand.ts); a URL the admin published serves whatever the admin
    // published, so it is labelled as such instead of as v1.8.
    const servesDriveFallback = resolvedUrl === APK_DOWNLOAD_PATH;
    return (
      <section aria-label="Android app download" style={{ overflowWrap: 'anywhere' }}>
        <h2>Get the {SITE_NAME} Android app</h2>
        <p>
          Download the {SITE_NAME} app for Android and use the assistant on your phone.
        </p>
        <a href={resolvedUrl ?? ''} download={APK_FILE_NAME} style={DOWNLOAD_LINK_STYLE}>
          Download the Android app (APK)
        </a>
        <p>
          Your browser shows the download progress — this page does not show a progress bar.
        </p>

        <h3>Latest verified build — Android APK v{APK_LATEST_VERSION}</h3>
        <p>
          The latest verified APK is{' '}
          <strong>
            version {APK_LATEST_VERSION} (versionCode {APK_LATEST_VERSION_CODE})
          </strong>{' '}
          — file {APK_LATEST_FILE_NAME}, {APK_LATEST_SIZE_DISPLAY} ({APK_LATEST_SIZE_BYTES} bytes),
          SHA-256 {APK_LATEST_SHA256_SHORT}.
        </p>
        {servesDriveFallback ? (
          <p>
            <strong>
              File on this link right now: {APK_CURRENT_FILE_LABEL} — not v{APK_LATEST_VERSION} yet.
            </strong>{' '}
            v{APK_LATEST_VERSION} goes live on this same link as soon as the Drive file is replaced; no website change
            is needed.
          </p>
        ) : (
          <p>
            <strong>
              File on this link right now: the APK the admin published — check its version in the Admin Panel before
              installing.
            </strong>{' '}
            The latest verified build is v{APK_LATEST_VERSION} ({APK_LATEST_SIZE_DISPLAY}, SHA-256{' '}
            {APK_LATEST_SHA256_SHORT}).
          </p>
        )}

        <h3>Download the website (ZIP)</h3>
        <p>
          The full {SITE_NAME} website as a ZIP file — {ZIP_FILE_NAME}, {ZIP_SIZE_DISPLAY} ({ZIP_SIZE_BYTES} bytes),
          SHA-256 {ZIP_SHA256_SHORT}. Download it on a computer, extract it, and open the website files.
        </p>
        <a href={ZIP_DOWNLOAD_PATH} download={ZIP_FILE_NAME} style={DOWNLOAD_LINK_STYLE}>
          Download the website (ZIP)
        </a>
        <p>
          <strong>
            File on this link right now: {ZIP_CURRENT_FILE_LABEL} — not the final ZIP yet.
          </strong>{' '}
          The final website ZIP goes live on this same link as soon as the Drive file is replaced; no website change
          is needed.
        </p>
        <p>
          <strong>A ZIP file is not an Android installer.</strong> It must be extracted (unzipped) on a computer
          first, and it cannot be installed on a phone. The ZIP contains the {SITE_NAME} website source code — not an
          app.
        </p>

        <h3>Installing the APK on Android</h3>
        <ol>
          {QUICK_INSTALL_STEPS.map((step) => (
            <li key={step.slice(0, 32)}>{step}</li>
          ))}
        </ol>
      </section>
    );
  }

  // No APK exists yet: say so plainly. No link is rendered at all.
  return (
    <section aria-label="Android app download">
      <h2>Get the {SITE_NAME} Android app</h2>
      <p>
        The {SITE_NAME} Android app (APK) is coming soon. There is no
        download link yet — the app will appear here as soon as a real APK
        build is published. The website already works in your browser.
      </p>
    </section>
  );
}
