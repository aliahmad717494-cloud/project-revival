// @ts-nocheck
import { getApiBaseUrl } from '../config';
/**
 * S3 — G13 Two-way translation (conversation mode).
 * Client conversation mode over the EXISTING translator:
 * POST /api/v1/translate (MyMemory first, AI-router fallback — the
 * reply labels its source). Each side speaks in their language; the
 * reply is translated + spoken in the other language.
 *
 * This module is the pure conversation state machine + the translate
 * call (fetch injected for tests). Speech in/out stays in the panel
 * (STT/TTS are browser APIs); this module never claims to translate
 * an ongoing phone/video call — that is APK-only (see TranslatorPanel).
 */
export type ConversationSide = 'A' | 'B';

export interface ConversationTurn {
  side: ConversationSide;
  original: string;
  from: string;
  to: string;
  translated: string;
  /** 'mymemory' | 'router' | other source string the server reported. */
  source: string | null;
  at: number;
}

export interface TranslateFn {
  (text: string, from: string, to: string): Promise<{ text: string; source: string | null }>;
}

/** Default translate implementation over the existing server route. */
export function createServerTranslator(baseUrl = getApiBaseUrl(), fetchFn: typeof fetch = fetch): TranslateFn {
  return async (text, from, to) => {
    const res = await fetchFn(`${baseUrl}/translate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, from, to }),
    });
    if (!res.ok) throw new Error(`translate failed: ${res.status}`);
    const json = await res.json() as { translatedText?: string; text?: string; source?: string; via?: string };
    const translated = json.translatedText ?? json.text ?? '';
    if (!translated) throw new Error('translate returned no text');
    return { text: translated, source: json.source ?? json.via ?? null };
  };
}

export function otherSide(side: ConversationSide): ConversationSide {
  return side === 'A' ? 'B' : 'A';
}

/** Translate one spoken turn to the other side's language. */
export async function translateConversationTurn(
  input: { side: ConversationSide; text: string; from: string; to: string },
  translate: TranslateFn,
): Promise<ConversationTurn> {
  const out = await translate(input.text, input.from, input.to);
  return {
    side: input.side,
    original: input.text,
    from: input.from,
    to: input.to,
    translated: out.text,
    source: out.source,
    at: Date.now(),
  };
}

export const CONVERSATION_TRANSLATION_NOTE =
  'Turn-by-turn translation inside the app. The translation source (MyMemory or AI router) is labelled on every reply. Translating live during a phone/video call needs the JSS app.';
