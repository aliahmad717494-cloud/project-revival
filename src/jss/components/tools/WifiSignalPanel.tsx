// @ts-nocheck
/**
 * Wi-Fi Signal Meter (#86) — HONESTLY UNAVAILABLE on the web.
 * Browsers expose no Wi-Fi signal API. The panel says so, explains
 * the APK route, and offers a live check button that returns the
 * server's honest 501 (apk_only) rather than a fake signal value.
 * On Android the real reading comes from JssWifiSignalPlugin
 * (WifiManager); see docs/TOOLS-100-s5.md for the registration lines
 * the coordinator applies.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, authHeaders, readBody, useToolGate, type SectionProps } from './ToolsKit';
import { WIFI_SIGNAL_WEB_UNAVAILABLE } from '../../modules/actions/tools-s5-core';

export function WifiSignalPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  // Stage C5: the honest-501 check itself passes through the Free-plan
  // gate — a Free user who has used up tool_wifi_signal for the day
  // sees the limit message instead of spending another check.
  const gate = useToolGate('tool_wifi_signal', baseUrl, csrfToken, fetchFn);
  const doFetch = fetchFn ?? globalThis.fetch;
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);

  async function onCheck() {
    if (!(await gate.reserveUse())) return;
    setWorking(true);
    try {
      const res = await doFetch(`${baseUrl}/tools-s5/wifi-signal`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({}),
      });
      const data = await readBody(res);
      setMessage(typeof data?.error?.message === 'string' ? data.error.message : WIFI_SIGNAL_WEB_UNAVAILABLE);
    } catch {
      setMessage(WIFI_SIGNAL_WEB_UNAVAILABLE);
    } finally {
      setWorking(false);
    }
  }

  return (
    <section aria-label="Wi-Fi Signal Meter">
      <h3>Wi-Fi Signal Meter</h3>
      <LimitNote text={WIFI_SIGNAL_WEB_UNAVAILABLE} />
      <GateNotice gate={gate} />
      <p>On the Android app (APK), the reading uses the WifiManager plugin and needs location permission.</p>
      <button type="button" onClick={() => void onCheck()} disabled={working}>{working ? 'Checking…' : 'Check Wi-Fi signal'}</button>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
