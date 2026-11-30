// @ts-nocheck
/**
 * Phase 6 (22 Nov 2026) — Help panel.
 *
 * The menu's Help destination: a short, honest guide to the app.
 * Nothing here is invented — the wake phrase comes from the caller,
 * the daily limit is the binding Free-plan limit (10 uses per feature
 * per day), and every button opens a real place in the app (AI Chat,
 * Settings, Privacy, or a category). One-line rows, no filler text
 * (§AM rule). Rendered by App.tsx when view === 'help', next to the
 * Privacy panel — the voice card above it stays visible, as with
 * Privacy.
 * Priority 7 (25 Nov 2026) — About JSS + FAQ live here too, with the same
 * verified copy as the marketing site (website/index.html): no invented
 * facts, no extra buttons, every link opens a real place in the app.
 */
import { DASHBOARD_ALL_ID } from './SectionRegistry';

interface HelpPanelProps {
  /** Active wake phrase (Admin-configured; default "Hey Ali"). */
  wakePhrase: string;
  onClose: () => void;
  /** Open the Settings drawer. */
  onOpenSettings: () => void;
  /** Open the Settings drawer scrolled to the AI Chat section. */
  onOpenChat: () => void;
  /** Open the Privacy panel. */
  onOpenPrivacy: () => void;
  /** Open a dashboard category ('all' opens the full list). */
  onSelectCategory: (categoryId: string) => void;
}

export default function HelpPanel({
  wakePhrase, onClose, onOpenSettings, onOpenChat, onOpenPrivacy, onSelectCategory,
}: HelpPanelProps) {
  return (
    <div className="voice-card help-panel" role="region" aria-label="Help">
      <div className="settings-head">
        <h2>Help</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close help">✕</button>
      </div>

      <section className="admin-section">
        <h3>Talk to Ali</h3>
        <p className="privacy-note">
          Say “{wakePhrase}” or tap the microphone above, then speak your request.
        </p>
      </section>

      <section className="admin-section">
        <h3>About JSS</h3>
        <p className="privacy-note">
          JSS (JS Services) is an AI voice assistant that answers to “Hey Ali”.
          Say the wake phrase and it listens hands-free — or tap to talk — and
          helps with prices, weather, calls, messages, reminders and your daily
          briefing, in 51 languages. Start free: every feature works on the Free
          plan, up to 10 uses a day, with $1, $10 and $100 monthly plans for
          higher limits.
        </p>
      </section>

      <section className="admin-section">
        <h3>Questions</h3>
        <p className="privacy-note">
          <strong>What is JSS?</strong>
        </p>
        <p className="privacy-note">
          JSS (JS Services) is an AI voice assistant. Say “Hey Ali” and it wakes,
          listens and helps — with prices, weather, calls, messages, reminders
          and your daily briefing. It works on this website and in the Android app.
        </p>
        <p className="privacy-note">
          <strong>Is my data private?</strong>
        </p>
        <p className="privacy-note">
          Wake-word detection runs on your device — nothing is recorded before
          you say “Hey Ali”, and the mic state is always visible. You can delete
          your data from the Privacy screen in the app.
        </p>
        <p className="privacy-note">
          <strong>How do I get the Android app?</strong>
        </p>
        <p className="privacy-note">
          Download the Android app (APK) from the Download section on this
          website and install it on your phone.
        </p>
        <p className="privacy-note">
          <strong>How many languages does JSS speak?</strong>
        </p>
        <p className="privacy-note">
          JSS is set up for 51 languages, including English and Roman Urdu spoken
          naturally. Mix them the way people actually talk — JSS follows the
          meaning, not a fixed script.
        </p>
      </section>

      <section className="admin-section">
        <h3>Find a feature</h3>
        <div className="admin-actions">
          <button type="button" className="btn" onClick={() => onSelectCategory(DASHBOARD_ALL_ID)}>
            View all sections
          </button>
          <button type="button" className="btn" onClick={onOpenChat}>
            AI Chat
          </button>
          <button type="button" className="btn" onClick={onOpenSettings}>
            Settings
          </button>
          <button type="button" className="btn" onClick={onOpenPrivacy}>
            Privacy
          </button>
        </div>
      </section>

      <section className="admin-section">
        <h3>Daily limits</h3>
        <p className="privacy-note">
          Free plan: 10 uses per feature per day. Your admin can raise the limit.
        </p>
      </section>

      <section className="admin-section">
        <h3>Your data</h3>
        <p className="privacy-note">
          History, reminders and local data are managed in the Privacy panel — clear
          history or delete local data there at any time.
        </p>
      </section>
    </div>
  );
}
