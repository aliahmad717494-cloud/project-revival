// @ts-nocheck
/**
 * Tools §AG Stream 4 — device tools panel: #61 battery health, #62 battery
 * %, #63 storage, #64 RAM, #65 device information, #66 screen resolution,
 * #67 vibration, #68 sensor tester, #69 colour picker, #70 brightness.
 *
 * Honesty is the point of this panel:
 * - #61: battery health % is NOT readable from any web API — the tool says
 *   so and shows only level + charging.
 * - #64: RAM is this tab's JS heap, labelled approximate — never device RAM.
 * - #70: web cannot read system brightness — the panel offers an in-app
 *   preview slider; real system brightness is APK-only (JssDeviceToolsPlugin).
 * - #62 reuses the existing BatterySection / modules/voice/battery.ts
 *   reading — wired into the Tools surface, not rebuilt.
 */
import { useRef, useState } from 'react';
import type { SectionProps } from '../_shared/SectionKit';
import {
  toolByKey,
  describeDevice,
  hexToRgb,
  rgbToHex,
  rgbToHsl,
  parseVibratePattern,
} from '../../modules/tools-s4/logic';
import {
  readBattery,
  readBatteryHealth,
  readStorageEstimate,
  describeStorage,
  readRam,
  describeRam,
  snapshotDevice,
  vibrate,
  detectSensors,
  describeSensors,
  readSystemBrightness,
  setSystemBrightness,
} from '../../modules/tools-s4/device';
import { ToolCard, ToolError, useToolGate } from './s4-shared';

export function DeviceToolsPanel(props: SectionProps) {
  const { gateMessage, gateBusy, reserve } = useToolGate(props);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<string | null>(null);
  const [battery, setBattery] = useState<string | null>(null);
  const [storage, setStorage] = useState<string | null>(null);
  const [ram, setRam] = useState<string | null>(null);
  const [deviceRows, setDeviceRows] = useState<{ label: string; value: string }[] | null>(null);
  const [vibrateNote, setVibrateNote] = useState<string | null>(null);
  const [vibratePattern, setVibratePattern] = useState('200');
  const [sensors, setSensors] = useState<ReturnType<typeof describeSensors> | null>(null);
  const [colorHex, setColorHex] = useState('#2563eb');
  const [brightness, setBrightness] = useState<string | null>(null);
  const [previewBrightness, setPreviewBrightness] = useState(100);

  async function checkHealth() {
    setError(null);
    if (!(await reserve('tool_battery_health'))) return;
    const h = await readBatteryHealth();
    setHealth(
      `${h.reason}${h.levelPercent !== null ? ` Current level: ${h.levelPercent}%${h.charging ? ' (charging)' : ''}.` : ' Battery level is also unavailable in this browser.'}`,
    );
  }

  async function checkBattery() {
    setError(null);
    if (!(await reserve('tool_battery_percent'))) return;
    const b = await readBattery();
    setBattery(
      b
        ? `Battery: ${Math.round(b.level * 100)}%${b.charging ? ' — charging' : ' — not charging'}.`
        : 'Battery level is unavailable in this browser (Safari/Firefox do not expose the Battery API).',
    );
  }

  async function checkStorage() {
    setError(null);
    if (!(await reserve('tool_storage_analyzer'))) return;
    setStorage(describeStorage(await readStorageEstimate()));
  }

  function checkRam() {
    setError(null);
    void reserve('tool_ram_monitor').then((allowed) => {
      if (!allowed) return;
      setRam(describeRam(readRam()));
    });
  }

  function showDeviceInfo() {
    setError(null);
    void reserve('tool_device_info').then((allowed) => {
      if (!allowed) return;
      setDeviceRows(describeDevice(snapshotDevice()));
    });
  }

  function testVibration() {
    setError(null);
    void reserve('tool_vibration').then((allowed) => {
      if (!allowed) return;
      const pattern = parseVibratePattern(vibratePattern);
      if (pattern === null) {
        setVibrateNote('Pattern must be milliseconds, e.g. "200" or "200, 100, 200".');
        return;
      }
      const res = vibrate(pattern);
      setVibrateNote(res.supported ? 'Vibrating now.' : (res.reason ?? 'Vibration is not supported here.'));
    });
  }

  function testSensors() {
    setError(null);
    void reserve('tool_sensor_tester').then((allowed) => {
      if (!allowed) return;
      setSensors(describeSensors(detectSensors()));
    });
  }

  async function checkBrightness() {
    setError(null);
    if (!(await reserve('tool_brightness'))) return;
    const res = await readSystemBrightness();
    setBrightness(
      res.available
        ? `System brightness: ${res.brightness === null ? 'unknown' : `${Math.round(res.brightness * 100)}%`}.`
        : (res.reason ?? 'System brightness cannot be read here.'),
    );
  }

  async function applyBrightness() {
    setError(null);
    if (!(await reserve('tool_brightness'))) return;
    const res = await setSystemBrightness(previewBrightness / 100);
    setBrightness(res.available ? `System brightness set to ${previewBrightness}%.` : (res.reason ?? 'Brightness could not be changed.'));
  }

  const rgb = hexToRgb(colorHex);
  const hsl = rgb ? rgbToHsl(rgb) : null;
  // Stage C5: the colour picker (#69) has no submit button (live input),
  // so it reserves ONE use the first time the colour changes in a visit;
  // a blocked verdict leaves the previous colour in place.
  const colorCountedRef = useRef(false);
  function onColorChange(next: string) {
    if (colorCountedRef.current) { setColorHex(next); return; }
    void reserve('tool_color_picker').then((ok) => {
      if (!ok) return;
      colorCountedRef.current = true;
      setColorHex(next);
    });
  }

  return (
    <div>
      <h2>Device Tools</h2>
      <ToolError message={gateMessage ?? error} />
      <ToolCard title="#61 · Battery Health Checker" limit={toolByKey('battery_health')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={() => void checkHealth()}>Check battery health</button>
        {health && <p>{health}</p>}
      </ToolCard>
      <ToolCard title="#62 · Battery Percentage Monitor" limit={toolByKey('battery_percent')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={() => void checkBattery()}>Read battery level</button>
        {battery && <p>{battery}</p>}
      </ToolCard>
      <ToolCard title="#63 · Storage Analyzer" limit={toolByKey('storage_analyzer')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={() => void checkStorage()}>Analyze storage</button>
        {storage && <p>{storage}</p>}
      </ToolCard>
      <ToolCard title="#64 · RAM Usage Monitor" limit={toolByKey('ram_monitor')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={checkRam}>Check RAM usage</button>
        {ram && <p>{ram}</p>}
      </ToolCard>
      <ToolCard title="#65 · Device Information" limit={toolByKey('device_info')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={showDeviceInfo}>Show device info</button>
        {deviceRows && (
          <ul>
            {deviceRows.map((r) => (
              <li key={r.label}><strong>{r.label}:</strong> {r.value}</li>
            ))}
          </ul>
        )}
      </ToolCard>
      <ToolCard title="#66 · Screen Resolution Checker" limit={toolByKey('screen_resolution')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={() => void reserve('tool_screen_resolution').then((ok) => { if (ok) setDeviceRows(describeDevice(snapshotDevice())); })}>Check resolution</button>
        {deviceRows && (
          <p>
            Screen: {deviceRows.find((r) => r.label === 'Screen')?.value} · Viewport: {deviceRows.find((r) => r.label === 'Viewport')?.value}
          </p>
        )}
      </ToolCard>
      <ToolCard title="#67 · Vibration Tester" limit={toolByKey('vibration')?.limit ?? ''}>
        <input aria-label="Vibration pattern in milliseconds" value={vibratePattern} onChange={(e) => setVibratePattern(e.target.value)} placeholder="200 or 200, 100, 200" style={{ width: 160 }} />{' '}
        <button className="btn" disabled={gateBusy} onClick={testVibration}>Vibrate</button>
        {vibrateNote && <p>{vibrateNote}</p>}
      </ToolCard>
      <ToolCard title="#68 · Sensor Tester" limit={toolByKey('sensor_tester')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={testSensors}>Detect sensors</button>
        {sensors && (
          <ul>
            {sensors.map((s) => (
              <li key={s.name}><strong>{s.name}:</strong> {s.present ? 'Detected' : 'Not detected'} — {s.note}</li>
            ))}
          </ul>
        )}
      </ToolCard>
      <ToolCard title="#69 · Color Picker" limit={toolByKey('color_picker')?.limit ?? ''}>
        <input type="color" aria-label="Pick a color" value={colorHex} onChange={(e) => onColorChange(e.target.value)} />{' '}
        <input aria-label="Hex color" value={colorHex} onChange={(e) => onColorChange(e.target.value)} style={{ width: 100 }} />
        {rgb && hsl && (
          <p>
            HEX {colorHex.toUpperCase()} · RGB({rgb.r}, {rgb.g}, {rgb.b}) · HSL({hsl.h}°, {hsl.s}%, {hsl.l}%)
            <br />
            <span style={{ display: 'inline-block', width: 48, height: 48, background: rgbToHex(rgb), border: '1px solid #999' }} />
          </p>
        )}
        {!rgb && <p>That is not a valid #RRGGBB colour.</p>}
      </ToolCard>
      <ToolCard title="#70 · Brightness Tester" limit={toolByKey('brightness')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={() => void checkBrightness()}>Read system brightness</button>
        {brightness && <p>{brightness}</p>}
        <label>
          In-app preview brightness{' '}
          <input type="range" min={20} max={100} value={previewBrightness} onChange={(e) => setPreviewBrightness(Number(e.target.value))} />
          {' '}{previewBrightness}%
        </label>
        <div style={{ filter: `brightness(${previewBrightness}%)`, border: '1px solid var(--hatch-widget-border, #ddd)', borderRadius: 8, padding: 8, marginTop: 8 }}>
          Preview area — this slider only changes this box, not your system brightness.
        </div>
        <p><button className="btn" disabled={gateBusy} onClick={() => void applyBrightness()}>Apply as system brightness (APK only)</button></p>
        <p><small>System brightness needs the JSS Android app + the system-settings permission.</small></p>
      </ToolCard>
    </div>
  );
}
