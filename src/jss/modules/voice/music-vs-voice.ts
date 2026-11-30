// @ts-nocheck
/**
 * S3 — N9 Music vs voice distinction (spectral classifier, wake path).
 *
 * Sits BEFORE the D2 pre-gate in the wake path and NEVER weakens it:
 * a window the classifier calls music is skipped exactly like a
 * D2-skipped window (model never runs, 2-frame count resets). A
 * window it calls speech/unknown is passed on to D2 unchanged.
 *
 * Rule (deliberately conservative — only pure sustained tones are
 * gated here, because real music with vocals, harmonics and dynamics
 * genuinely looks like speech to every cheap spectral feature):
 *   music  <=>  dominant-bin share >= 0.50 AND modulation < 1.5 dB
 * Recorded speech never reaches a dominant-bin share of 0.50 (worst
 * measured speech maxbin_mel 0.39 — docs/NOISE-REJECTION-INVESTIGATION.md
 * §3e), so the rule cannot skip a genuine "Hey Ali" on the recorded
 * sets; pure sine tones sit at 0.69–0.73 share with ~0.08 dB modulation.
 * Real music (instruments + vocals + changing dynamics) usually FAILS
 * this rule and is NOT claimed to be rejected — that limit is stated
 * in the UI and in docs/_wiring/s3-manifest.md. D2 remains the
 * non-speech defence; this classifier is an extra, narrow gate for
 * sustained tonal content only.
 */
export interface MusicVsVoiceFeatures {
  /** Largest single FFT bin's share of total power (0–1). */
  maxBinShare: number;
  /** D2 modulation: std of 10 ms RMS in dB over active frames. */
  modStdActiveDb: number;
  /** D2 flatness (geomean/arithmean), for reporting only. */
  flatFft: number;
}

export const MUSIC_MAX_BIN_SHARE = 0.5;
export const MUSIC_MAX_MOD_DB = 1.5;

export type MusicVsVoiceLabel = 'music' | 'speech-or-unknown';

/** Pure classification — no audio, no model, no side effects. */
export function classifyMusicVsVoice(f: MusicVsVoiceFeatures): MusicVsVoiceLabel {
  if (f.maxBinShare >= MUSIC_MAX_BIN_SHARE && f.modStdActiveDb < MUSIC_MAX_MOD_DB) return 'music';
  return 'speech-or-unknown';
}

/** Dominant-bin share of a mean power spectrum (bin 0 excluded, like D2). */
export function computeMaxBinShare(meanPowerSpectrum: ArrayLike<number>): number {
  let total = 0;
  let max = 0;
  for (let i = 1; i < meanPowerSpectrum.length; i++) {
    const v = meanPowerSpectrum[i];
    total += v;
    if (v > max) max = v;
  }
  return total > 0 ? max / total : 0;
}

export const MUSIC_VS_VOICE_NOTE =
  'Sustained-tone gate only: it stops pure tones / held notes from waking the assistant. Real music with vocals and changing dynamics is not reliably distinguished — it may still wake the assistant.';
