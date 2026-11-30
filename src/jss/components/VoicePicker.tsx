// @ts-nocheck
/**
 * VoicePicker — varied assistant voice picker (round §AM, 22 Nov 2026;
 * voice rule corrected 22 Nov ~05:12 PKT: 10 VARIED voices, default
 * adult man 20–30 — supersedes the earlier male-only order).
 *
 * Lists the real voices the device actually reports
 * (`speechSynthesis.getVoices()`, via `buildVoicePickerModel`): the 10
 * type slots (adult men, boy/child, small child, old man, woman, girl
 * child, old woman) filled only with voices that exist, plus an
 * "Other" section for real voices whose type cannot be told from the
 * name. Empty slots are absent — never faked. Each row has a Preview
 * button that speaks a sample line in exactly that voice. The choice
 * is saved through the existing settings store (`voiceName`) by the
 * parent — this component only reports the chosen name via `onSelect`.
 *
 * TEXT CLEANUP RULE (Ali, 22 Nov 2026, binding): picker rows are
 * one-line and point-to-point — voice name + selected/playing state,
 * nothing more. No filler paragraphs, no explanatory text blocks.
 * The honest filled count is one short line; a saved voice that is
 * not on this device gets one short line, not an explanation.
 */
import { useEffect, useState } from 'react';
import {
  buildVoicePickerModel,
  VOICE_SLOT_TARGET_COUNT,
  PREVIEW_SAMPLE_TEXT,
  type VoiceLike,
  type VoiceSlot,
} from '../modules/text-to-speech/voice-types';

export interface VoicePickerProps {
  /** Voices the device reports (App feeds `speechSynthesis.getVoices()`). */
  availableVoices: VoiceLike[];
  /** Saved voice name (`settings.voiceName`), or null. */
  selectedVoiceName: string | null;
  /** Called with the chosen voice NAME — the parent persists it. */
  onSelect: (voiceName: string) => void;
  /** Preview override (tests inject a spy; default speaks for real). */
  onPreview?: (voice: VoiceLike) => void;
  /** Sample line the Preview button speaks (default: English greeting). */
  sampleText?: string;
}

/**
 * Speak the sample line in exactly `voice`, through the device's
 * speech synthesis. Returns false (and speaks nothing) when synthesis
 * is unavailable or the voice is no longer on the device — a preview
 * must never fall back to a different voice. Exported for tests.
 */
export function previewVoice(voice: VoiceLike, sampleText: string = PREVIEW_SAMPLE_TEXT): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    const synth = window.speechSynthesis;
    const real = synth.getVoices().find((v) => v.name === voice.name && v.lang === voice.lang);
    if (!real) return false;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(sampleText);
    utter.lang = voice.lang;
    utter.voice = real;
    synth.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export default function VoicePicker({
  availableVoices,
  selectedVoiceName,
  onSelect,
  onPreview,
  sampleText = PREVIEW_SAMPLE_TEXT,
}: VoicePickerProps) {
  const model = buildVoicePickerModel(availableVoices);
  const filledSlots = model.slots.filter((s): s is VoiceSlot & { voice: VoiceLike } => s.voice !== null);
  const [previewing, setPreviewing] = useState<string | null>(null);

  // The "playing" label clears itself shortly after a preview starts;
  // speechSynthesis gives no reliable cross-browser end event here.
  useEffect(() => {
    if (previewing === null) return;
    const timer = window.setTimeout(() => setPreviewing(null), 8000);
    return () => window.clearTimeout(timer);
  }, [previewing]);

  const listedNames = new Set<string>([
    ...filledSlots.map((s) => s.voice.name),
    ...model.other.map((v) => v.name),
  ]);
  const selectedIsListed = selectedVoiceName !== null && listedNames.has(selectedVoiceName);
  const hasRows = filledSlots.length > 0 || model.other.length > 0;

  const handlePreview = (voice: VoiceLike) => {
    if (onPreview) {
      onPreview(voice);
    } else {
      previewVoice(voice, sampleText);
    }
    setPreviewing(voice.name);
  };

  const renderRow = (label: string, voice: VoiceLike) => {
    const selected = voice.name === selectedVoiceName;
    const isPreviewing = previewing === voice.name;
    return (
      <div key={`${voice.name}|||${voice.lang}`} className="voice-picker-row">
        <button
          type="button"
          role="radio"
          aria-checked={selected}
          aria-label={`${label} — ${voice.name} (${voice.lang})`}
          className="voice-picker-option"
          onClick={() => onSelect(voice.name)}
        >
          <span>
            {label} — {voice.name}
          </span>
          {selected && <span aria-label="Selected voice"> · Selected</span>}
        </button>
        <button
          type="button"
          className="btn small-btn"
          aria-label={`Preview ${voice.name}`}
          onClick={() => handlePreview(voice)}
        >
          {isPreviewing ? 'Playing…' : 'Preview'}
        </button>
      </div>
    );
  };

  return (
    <div className="voice-picker" aria-label="Assistant voice">
      <p>
        <strong>
          {model.filledCount} of {VOICE_SLOT_TARGET_COUNT} voices
        </strong>
      </p>

      {selectedVoiceName !== null && !selectedIsListed && (
        <p className="warning-text">Saved voice “{selectedVoiceName}” is not on this device.</p>
      )}

      {!hasRows ? (
        <p>No voice on this device.</p>
      ) : (
        <div role="radiogroup" aria-label="Voices">
          {filledSlots.map((slot) => renderRow(slot.label, slot.voice))}
          {model.other.map((voice) => renderRow('Other', voice))}
        </div>
      )}
    </div>
  );
}
