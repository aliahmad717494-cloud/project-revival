// @ts-nocheck
/**
 * Big visible Stop control (MASTER FINAL BUILD, Stream 3, §A5).
 *
 * "Stop" / "Ruk jao" / "Bas" in any supported language stops the
 * assistant instantly — mid-sentence, mid-action. The voice stop
 * intent already parses; this is the VISIBLE control for the same
 * action: one large, unmissable button. App wires `onStop` to its
 * `stopAll()` (STT abort + TTS cancel + speak-token invalidation, so
 * a late AI reply is never spoken) — see
 * src/modules/voice/stop.ts `stopEverything()` for the coordination
 * that stops TTS + STT + a pending send together.
 *
 * Presentational only: it calls `onStop` and nothing else, so it is
 * safe to render in tests with a stub.
 */

interface Props {
  /** App's stop handler (stopAll / stopEverything). Required. */
  onStop: () => void;
  /** Disable while nothing is running (optional). */
  disabled?: boolean;
  /** Button label (default: "Stop"). */
  label?: string;
}

export default function StopButton({ onStop, disabled = false, label = 'Stop' }: Props) {
  return (
    <button
      type="button"
      data-testid="stop-button"
      aria-label="Stop the assistant"
      disabled={disabled}
      onClick={onStop}
      style={{
        display: 'block',
        width: '100%',
        minHeight: 64,
        padding: '16px 24px',
        fontSize: 20,
        fontWeight: 700,
        lineHeight: 1.2,
        color: '#ffffff',
        backgroundColor: '#c81e1e',
        border: 'none',
        borderRadius: 12,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      ⏹ {label}
    </button>
  );
}
