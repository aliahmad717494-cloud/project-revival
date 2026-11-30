// @ts-nocheck
/** Text-to-speech provider interface — swappable without touching the app. */
export interface TextToSpeechProvider {
  readonly id: string;
  readonly label: string;
  readonly isSupported: boolean;
  readonly requiresInternet: boolean;
  listVoices(): SpeechSynthesisVoice[];
  speak(text: string, opts: {
    rate: number;
    lang: string;
    voiceName: string | null;
    /** 0–1, default 1. */
    volume?: number;
    onEnd: () => void;
    onError: (error: string) => void;
  }): void;
  cancel(): void;
  /** Stop speaking immediately (tap-to-interrupt). Defaults to cancel(). */
  interrupt?(): void;
  pause?(): void;
  resume?(): void;
  readonly isSpeaking: boolean;
}
