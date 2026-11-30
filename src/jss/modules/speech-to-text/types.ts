// @ts-nocheck
/** Speech-to-text provider interface — swappable without touching the app. */
export interface SpeechRecognitionResult {
  transcript: string;
  isFinal: boolean;
  confidence: number; // 0–1, 0 when the provider does not report one
  /** BCP-47 locale that actually produced this result (the chain entry
   *  in use when the result arrived). ULTIMATE MASTER: language
   *  detection reads this first — see modules/language/detect.ts. */
  locale?: string;
}

export interface SpeechToTextProvider {
  readonly id: string;
  readonly label: string;
  /** True when this provider can run in the current browser. */
  readonly isSupported: boolean;
  /** True when recognition needs an internet connection. */
  readonly requiresInternet: boolean;
  start(lang: string, callbacks: {
    onResult: (r: SpeechRecognitionResult) => void;
    onError: (error: SpeechToTextError) => void;
    onEnd: () => void;
  }, options?: { locales?: string[] }): void;
  stop(): void;
  abort(): void;
  /** True while a recognition session is running. */
  readonly isActive?: boolean;
}

export type SpeechToTextError =
  | 'not-allowed'        // microphone permission denied
  | 'no-speech'
  | 'audio-capture'      // no microphone found / capture failed
  | 'network'            // service unreachable (cloud recognisers)
  | 'not-supported'      // browser has no provider
  | 'aborted'
  | 'unknown';
