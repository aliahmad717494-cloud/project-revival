// @ts-nocheck
/**
 * Stream 5 — Theme picker + text size (MASTER FINAL BUILD, 17 Nov 2026,
 * docs/NEXT-LEVEL-FEATURES-BACKLOG.md §A7 / §E4).
 *
 * The seven colour themes + Small / Medium / Large text, in plain
 * language a normal (non-technical) user understands. Mounted in the
 * Client Panel (SettingsPanel), after the wake-word filters so the
 * filters stay at the top of the panel.
 *
 * Behaviour: picking a theme or a text size applies it immediately
 * (data-theme / data-font-size on <html>), saves it on this device
 * (localStorage — survives refresh even before login) and tries the
 * account copy (PUT /api/v1/me/settings, Stream 2). The status line
 * says plainly where it was saved — never a silent failure.
 * `fetchFn` is injectable so tests can mock the server; it defaults
 * to the global fetch.
 */
import { useEffect, useState } from 'react';
import {
  applyFontSize, applyTheme, FONT_SIZES, initAppearance, loadFontSize,
  loadTheme, saveUserAppearance, THEMES,
  type FontSizeId, type ThemeId,
} from '../modules/settings/themes';
import { CardBody, CardContainer, CardItem } from './ThreeDCard';
import { MOTION } from '../modules/animation/motion-tokens';

interface ThemePickerProps {
  /** Mockable fetch for the account save (defaults to global fetch). */
  fetchFn?: typeof fetch;
  /** Admin-set default theme for fresh installs (from Admin settings). */
  adminDefaultTheme?: ThemeId | null;
}

export default function ThemePicker({ fetchFn, adminDefaultTheme }: ThemePickerProps) {
  const [theme, setTheme] = useState<ThemeId>(() => loadTheme());
  const [fontSize, setFontSize] = useState<FontSizeId>(() => loadFontSize());
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  // Apply the stored appearance (or the admin default on a fresh
  // install) when the panel opens, so the choice is live even if the
  // app-start wiring has not run yet.
  useEffect(() => {
    const applied = initAppearance(adminDefaultTheme ?? null);
    setTheme(applied.theme);
    setFontSize(applied.fontSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickTheme = (id: ThemeId) => {
    applyTheme(id);
    setTheme(id);
    setSaveStatus('Saving…');
    void saveUserAppearance({ theme: id }, fetchFn).then((r) => {
      setSaveStatus(
        r.saved === 'server'
          ? `“${THEMES.find((t) => t.id === id)?.name}” saved to your account.`
          : `“${THEMES.find((t) => t.id === id)?.name}” saved on this device. ${r.error ?? ''}`.trim(),
      );
    });
  };

  const pickFontSize = (id: FontSizeId) => {
    applyFontSize(id);
    setFontSize(id);
    setSaveStatus('Saving…');
    void saveUserAppearance({ font_size: id }, fetchFn).then((r) => {
      setSaveStatus(
        r.saved === 'server'
          ? `${FONT_SIZES.find((f) => f.id === id)?.name} text saved to your account.`
          : `${FONT_SIZES.find((f) => f.id === id)?.name} text saved on this device. ${r.error ?? ''}`.trim(),
      );
    });
  };

  return (
    <div className="theme-picker" aria-label="Colour theme and text size">
      <h3>Look &amp; text size</h3>
      <p><small>Choose how the app looks and how big the text is.</small></p>
      <div className="field">
        <span id="theme-picker-label">Colour theme</span>
        <div className="theme-buttons" role="group" aria-labelledby="theme-picker-label">
          {THEMES.map((t) => (
            // W4 visual-effects round (23 Nov 2026): each theme button
            // is a 3D card (tilt + pointer highlight). The button
            // itself is untouched — it stays the working control.
            <CardContainer key={t.id} className="theme-card-3d">
              <CardBody className="theme-card-3d-body">
                <CardItem translateZ={MOTION.cardDepthPx} className="theme-card-3d-item">
                  <button
                    type="button"
                    className={`btn theme-btn ${theme === t.id ? 'active' : ''}`}
                    aria-pressed={theme === t.id}
                    onClick={() => pickTheme(t.id)}
                  >
                    <strong>{t.name}</strong>
                    <small>{t.description}</small>
                  </button>
                </CardItem>
              </CardBody>
            </CardContainer>
          ))}
        </div>
      </div>
      <div className="field">
        <span id="font-size-label">Text size</span>
        <div className="preset-buttons" role="group" aria-labelledby="font-size-label">
          {FONT_SIZES.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`btn preset-btn ${fontSize === f.id ? 'active' : ''}`}
              aria-pressed={fontSize === f.id}
              onClick={() => pickFontSize(f.id)}
            >
              {f.name}
            </button>
          ))}
        </div>
      </div>
      {saveStatus && <p className="registry-msg" role="status">{saveStatus}</p>}
    </div>
  );
}
