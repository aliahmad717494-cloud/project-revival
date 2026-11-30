// @ts-nocheck
/**
 * §AM Stream S4 (22 Nov 2026) — your preferences panel.
 *
 * The user's own name, home city and greeting preferences, stored
 * locally on this device only (personal-preferences store — never
 * sent to a server, never part of a named voice profile). What each
 * field is actually used for is written next to it, so the panel
 * never promises a use it does not have:
 * - Name: the first-open greeting, the "start my day" briefing, and
 *   voice replies address you by name.
 * - Home city: echoed in the day briefing only (never used to invent
 *   a forecast — weather / prayer lookups stay honestly unconnected).
 * - Greeting style / on-off: the first-open-of-the-day greeting.
 *
 * Voice equivalents exist for the same store: "my name is …",
 * "what is my name", "forget my name", "my home city is …" and
 * "what is my home city" (quick-shortcuts module).
 *
 * Presentation (UI/UX transformation, 23 Nov 2026, Agent B): profile
 * settings cards, helper text in the UI (not only the file comment),
 * an animated toggle for the greeting, and destructive actions styled
 * as destructive. Behaviour and confirm flows are unchanged.
 *
 * Agent D (23 Nov 2026): name / city / greeting-style fields and the
 * save / destructive buttons now use the shared premium-ui primitives
 * (TextField, Select, PrimaryButton, DestructiveButton). The greeting
 * toggle stays on premium-forms: Toggle has no visible-label slot.
 */
import { useState } from 'react';
import {
  cleanDisplayName,
  cleanHomeCity,
  loadPersonalPreferences,
  resetPersonalPreferences,
  savePersonalPreferences,
  type GreetingStyle,
  type PersonalPreferences,
} from '../modules/settings/personal-preferences';
import './_shared/premium-forms.css';
import { DestructiveButton, PrimaryButton, Select, TextField } from './_shared/premium-ui';

export default function PersonalPreferencesSection() {
  const [prefs, setPrefs] = useState<PersonalPreferences>(() => loadPersonalPreferences());
  const [nameInput, setNameInput] = useState(prefs.displayName ?? '');
  const [cityInput, setCityInput] = useState(prefs.homeCity ?? '');
  const [style, setStyle] = useState<GreetingStyle>(prefs.greetingStyle);
  const [enabled, setEnabled] = useState(prefs.greetingEnabled);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function save(e: React.FormEvent): void {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const name = nameInput.trim() ? cleanDisplayName(nameInput) : null;
    if (nameInput.trim() && name === null) {
      setError('That name could not be saved — use up to 40 letters.');
      return;
    }
    const city = cityInput.trim() ? cleanHomeCity(cityInput) : null;
    if (cityInput.trim() && city === null) {
      setError('That city could not be saved — use up to 60 letters.');
      return;
    }
    const next = savePersonalPreferences({
      displayName: name,
      homeCity: city,
      greetingStyle: style,
      greetingEnabled: enabled,
    });
    setPrefs(next);
    setNameInput(next.displayName ?? '');
    setCityInput(next.homeCity ?? '');
    setNotice('Your preferences are saved on this device.');
  }

  function forgetName(): void {
    const next = savePersonalPreferences({ ...loadPersonalPreferences(), displayName: null });
    setPrefs(next);
    setNameInput('');
    setNotice('Name forgotten.');
  }

  function clearAll(): void {
    const next = resetPersonalPreferences();
    setPrefs(next);
    setNameInput('');
    setCityInput('');
    setStyle(next.greetingStyle);
    setEnabled(next.greetingEnabled);
    setNotice('All your preferences are cleared.');
  }

  return (
    <section aria-label="Your preferences" data-testid="personal-preferences-section" className="panel pf-card">
      <h2>Your preferences</h2>
      <form onSubmit={save} className="pf-form">
        <div className="pf-field-row">
          <TextField
            label="Your name"
            id="prefs-name"
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            aria-label="Your name"
            maxLength={40}
            placeholder="How should the assistant address you?"
            hint="Used in the first-open greeting, the day briefing, and voice replies."
          />
          <TextField
            label="Home city"
            id="prefs-city"
            type="text"
            value={cityInput}
            onChange={(e) => setCityInput(e.target.value)}
            aria-label="Home city"
            maxLength={60}
            placeholder="e.g. Lahore"
            hint="Mentioned in the day briefing only — never used to invent a forecast."
          />
        </div>
        <Select
          label="Greeting style"
          id="prefs-greeting-style"
          value={style}
          onChange={(e) => setStyle(e.target.value as GreetingStyle)}
          aria-label="Greeting style"
          options={[
            { value: 'warm', label: 'Warm' },
            { value: 'brief', label: 'Brief' },
          ]}
          hint="How the first greeting of the day sounds."
        />
        <div className="pf-switch-row">
          <span id="greet-toggle-label">Greet me on the first open of the day</span>
          <button
            type="button"
            className={`pf-switch ${enabled ? 'on' : ''}`}
            role="switch"
            aria-checked={enabled}
            aria-labelledby="greet-toggle-label"
            onClick={() => setEnabled((v) => !v)}
          >
            <span className="knob" />
          </button>
        </div>
        <div className="pf-actions">
          <PrimaryButton type="submit">Save preferences</PrimaryButton>
        </div>
      </form>
      <div className="pf-actions" style={{ marginTop: 16 }}>
        <DestructiveButton
          className="small-btn pf-btn-danger"
          data-testid="preferences-forget-name"
          onClick={forgetName}
          disabled={!prefs.displayName}
        >
          Forget my name
        </DestructiveButton>
        <DestructiveButton
          className="small-btn pf-btn-danger"
          data-testid="preferences-clear-all"
          onClick={clearAll}
        >
          Clear all preferences
        </DestructiveButton>
      </div>
      {error && <p role="alert" className="pf-error">{error}</p>}
      {notice && <p className="pf-notice">{notice}</p>}
    </section>
  );
}
