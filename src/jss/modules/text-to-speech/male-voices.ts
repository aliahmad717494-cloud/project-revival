// @ts-nocheck
/**
 * Male-only TTS voice layer — COMPATIBILITY SHIM (round §AM, 22 Nov 2026).
 *
 * Ali's correction (22 Nov 2026 ~05:12 PKT) SUPERSEDES the "10 male
 * voices, zero female" rule: the picker now holds 10 VARIED voices
 * with an adult-man default — see
 * `modules/text-to-speech/voice-types.ts`, the canonical module.
 * This file keeps the old import path working (VoicePicker, the §AM
 * male-voices tests, and `voice/tts-voice-select.ts` import from
 * here) by re-exporting everything. ADD-ONLY: nothing was deleted;
 * the male-only helpers still behave exactly as S2 built them.
 * New code should import from `./voice-types` instead.
 */
export {
  MALE_VOICE_TARGET_COUNT,
  PREVIEW_SAMPLE_TEXT,
  MALE_FIRST_NAMES,
  FEMALE_FIRST_NAMES,
  classifyVoiceGender,
  filterMaleVoices,
  selectMaleVoice,
  describeMaleVoiceChoice,
  describeMaleVoiceAvailability,
  // General (variety-correction) API, also available from ./voice-types.
  classifyVoiceType,
  filterVoicesByType,
  buildVoiceSlots,
  buildVoicePickerModel,
  selectVariedVoice,
  selectDefaultVoice,
  describeVariedVoiceChoice,
  describeVoiceVarietyAvailability,
  VOICE_SLOT_DEFS,
  VOICE_SLOT_TARGET_COUNT,
  VOICE_TYPE_LABELS,
} from './voice-types';
export type { VoiceLike, VoiceGender, VoiceType, VoiceSlot, VoiceSlotDef, VoicePickerModel } from './voice-types';
