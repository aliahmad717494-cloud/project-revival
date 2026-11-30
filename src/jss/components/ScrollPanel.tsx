// @ts-nocheck
/**
 * Scroll section — Client Panel (backlog §Y, 19 Nov 2026).
 *
 * Shows today's approximate reel count + a test button (scroll once)
 * + the AccessibilityService status (enabled/disabled, with a deep
 * link to Android Settings). The service is ANDROID-ONLY and works
 * only in the sideloaded APK — on the web build the panel says so
 * honestly instead of showing a fake status.
 *
 * CONSENT FIRST: the scroll service can only be enabled after the
 * user reads the disclosure below and ticks the consent box. The
 * service acts ONLY on the user's explicit voice command ("scroll
 * next") or the test button — never on its own. The reel count is
 * stored on this device only (localStorage) and is labelled
 * approximate everywhere: TikTok / Instagram / Facebook change their
 * UI, so counting is best-effort and fragile by design.
 *
 * NOT wired into App.tsx by this worker — the coordinator mounts it
 * (exact snippet in docs/SCROLL-REEL-COUNTER.md §5).
 */
import { useCallback, useEffect, useState } from 'react';
import type { SectionProps } from './_shared/SectionKit';
import {
  defaultScrollNativePort,
  dispatchScroll,
  getReelCounts,
  getScrollStatus,
  isScrollConsentGranted,
  openAccessibilitySettings,
  openAppSettings,
  setScrollConsent,
  subscribeReelObserved,
  type ScrollServiceStatus,
} from '../modules/scroll/scroll-service';
import { localStorageCounterStore, resetScrollSession, type ReelCounts } from '../modules/scroll/scroll-counter';

export function ScrollPanel({ skipInitialLoad = false }: SectionProps) {
  const [counts, setCounts] = useState<ReelCounts | null>(null);
  const [status, setStatus] = useState<ScrollServiceStatus | null>(null);
  const [consent, setConsent] = useState<boolean>(() => isScrollConsentGranted());
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setCounts(getReelCounts(localStorageCounterStore()));
    try {
      setStatus(await getScrollStatus());
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    if (skipInitialLoad) return;
    void refresh();
    // Live-update the count when the native service observes a reel.
    const unsubscribe = subscribeReelObserved(() => {
      setCounts(getReelCounts(localStorageCounterStore()));
    });
    return unsubscribe;
  }, [refresh, skipInitialLoad]);

  async function testScroll() {
    setBusy(true);
    setNotice(null);
    try {
      const result = await dispatchScroll('forward');
      setCounts(result.counts);
      setNotice(
        result.scrolled
          ? `Scroll ho gaya — aaj takreeban ${result.counts.today} reels.`
          : (result.note ?? 'Scroll nahi ho saka.'),
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  function toggleConsent(checked: boolean) {
    setConsent(checked);
    setScrollConsent(checked);
    void setScrollConsentNative(checked);
    setNotice(
      checked
        ? 'Consent mil gayi — ab "scroll next" kehne par agent feed scroll karega.'
        : 'Consent wapas le li gayi — agent ab kisi app ko scroll nahi karega.',
    );
  }

  async function setScrollConsentNative(granted: boolean) {
    // Best-effort mirror of the consent flag into the native plugin
    // (so scrollFeed() can refuse without the web flag). Failure here
    // never blocks the local flag — the web flag is the gate the
    // action checks first.
    try {
      const port = defaultScrollNativePort();
      if (port) await port.setConsent(granted);
    } catch {
      /* web build / old APK — local consent still applies */
    }
  }

  async function openSettings() {
    const opened = await openAccessibilitySettings();
    setNotice(
      opened
        ? 'Accessibility Settings khul gayi hain — "JSS" on karein.'
        : 'Settings nahi khul sakin — Android Settings → Accessibility mein khud "JSS" on karein.',
    );
  }

  async function openAppInfo() {
    const opened = await openAppSettings();
    setNotice(
      opened
        ? 'App info khul gaya hai — Restricted Settings allow karein (Android 13+ sideloaded apps ke liye zaroori hai), phir Accessibility on karein.'
        : 'App info nahi khul saka — Settings → Apps → JSS → Restricted Settings allow karein.',
    );
  }

  function resetSession() {
    const next = resetScrollSession(localStorageCounterStore());
    setCounts({
      today: next.dayCount,
      session: next.sessionCount,
      total: next.totalCount,
      todayCommanded: next.dayCommanded,
      todayObserved: next.dayObserved,
      approximate: true as const,
    });
    setNotice('Session reset ho gaya — aaj ka total waisa hi hai.');
  }

  const statusText = status === null
    ? 'Status maloom nahi — web build mein scroll available nahi hai.'
    : !status.nativeAvailable
      ? 'Web build — scroll sirf Android APK mein chalta hai.'
      : status.enabled
        ? 'Accessibility service ON hai.'
        : 'Accessibility service OFF hai — neeche Settings khol kar on karein.';

  return (
    <section aria-label="Scroll and reel counter" data-testid="scroll-panel">
      <h2>Scroll + Reel Counter</h2>
      <p>
        Voice se feed scroll karein — TikTok, Instagram ya Facebook khol kar &ldquo;scroll next&rdquo;,
        &ldquo;scroll karo&rdquo; ya &ldquo;agli reel&rdquo; kahen. Agent sirf aap ke kehne par scroll karta hai,
        khud se kabhi nahi.
      </p>
      <p>
        Aaj ki reels (takreeban): {counts === null ? '—' : counts.today} — is session mein:{' '}
        {counts === null ? '—' : counts.session} — kul: {counts === null ? '—' : counts.total}
      </p>
      <p>
        Ye gintee andaza hai, exact nahi — TikTok / Instagram apni UI badalte rehte hain, is liye
        kuch reels chhoot sakti hain ya zyada ginni ja sakti hain.
      </p>
      <p>Status: {statusText}</p>
      {status !== null && status.lastPackage ? <p>Last app: {status.lastPackage}</p> : null}

      <h3>Consent (pehle parh lein)</h3>
      <p>
        Scroll on karne se agent ko aap ke phone ki Accessibility permission milti hai — is se
        agent doosri apps (TikTok, Instagram, Facebook) ki screen par scroll kar sakta hai aur
        dekh sakta hai ke kaun si reel samne hai. Agent aap ki screen ka data kahin nahi bhejta —
        reel gintee sirf is phone par save hoti hai. Android 13+ par sideloaded app ke liye
        pehle App info mein Restricted Settings allow karni parti hai. Android 17 ki Advanced
        Protection aane par ye service band bhi ho sakti hai — us waqt app bata dega.
      </p>
      <label>
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => toggleConsent(e.target.checked)}
        />
        {' '}Main samajh gaya / gayi hoon — agent ko meri marzi se feed scroll karne ki ijazat hai.
      </label>

      <div>
        <button type="button" onClick={testScroll} disabled={busy || !consent}>
          Scroll once (test)
        </button>{' '}
        <button type="button" onClick={openSettings}>
          Open Accessibility Settings
        </button>{' '}
        <button type="button" onClick={openAppInfo}>
          Open App Info (Restricted Settings)
        </button>{' '}
        <button type="button" onClick={resetSession}>
          Reset session
        </button>
      </div>
      {notice ? <p>{notice}</p> : null}
      {skipInitialLoad ? null : null}
    </section>
  );
}

export default ScrollPanel;
