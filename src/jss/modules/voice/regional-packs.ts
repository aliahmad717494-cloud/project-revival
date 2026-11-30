// @ts-nocheck
/**
 * S3 — G20 Regional language packs + G19 Code-switching (parser data).
 *
 * G20: basic intent patterns for Sindhi, Pashto, Balochi and Punjabi
 * (time / date / stop / call / greeting) — BASIC COVERAGE only: five
 * intents, common phrasings, no full grammar. Punjabi extends the
 * existing PA pack (which already covers the main intents) with the
 * Roman-Punjabi variants users actually speak.
 * G19: Urdu-English mixed utterances ("mera kal ka meeting kab hai",
 * "time kya hai", "call karo Ahmed ko") — mixed-language patterns
 * that match when neither a pure-English nor a pure-Urdu pattern
 * fires. A mixed question about WHEN something is ("meeting kab hai")
 * is a date question, never a new event — the parser must not create
 * an event from a question.
 *
 * Both live here as data + a pure matcher; parser.ts calls
 * `matchRegionalOrMixed` as step 7 (after base + S6 + wait/stop +
 * correction + follow-up + focus-words), so existing behaviour is
 * untouched when these do not match.
 */
export type RegionalIntent = 'get_time' | 'get_date' | 'stop' | 'call_contact' | 'greeting';

export interface RegionalMatch {
  intent: RegionalIntent;
  /** Contact name for call_contact. */
  name?: string;
  /** Date word for get_date ('kal' = tomorrow, 'aaj' = today). */
  dateWord?: string;
  language: 'sindhi' | 'pashto' | 'balochi' | 'punjabi' | 'mixed';
}

interface Pattern {
  re: RegExp;
  intent: RegionalIntent;
  language: RegionalMatch['language'];
  /** Capture group holding the contact name for call_contact patterns. */
  nameGroup?: 1 | 2;
}

const P: Pattern[] = [
  // ---- Sindhi (Roman + Arabic script) ----
  { re: /^(time|waqt|wakt)\s+(kiya|cha|aahe|kedo)\s*(aahe)?$/, intent: 'get_time', language: 'sindhi' },
  { re: /^(time|waqt)\s+kiya\s+aahe$/, intent: 'get_time', language: 'sindhi' },
  { re: /^(aaj|kal)\s+(kiya|cha)\s+(tareekh|date)\s*(aahe)?$/, intent: 'get_date', language: 'sindhi' },
  { re: /^(tareekh|date)\s+kiya\s+aahe$/, intent: 'get_date', language: 'sindhi' },
  { re: /^(bas|ruk|beho|rukji)$/, intent: 'stop', language: 'sindhi' },
  { re: /^(salam|assalam o alaikum|salaam)$/, intent: 'greeting', language: 'sindhi' },
  // ---- Pashto (Roman + Arabic script) ----
  { re: /^(time|waqt)\s+(sa|tso|de)$/, intent: 'get_time', language: 'pashto' },
  { re: /^(sa|tso)\s+(time|waqt)\s+de$/, intent: 'get_time', language: 'pashto' },
  { re: /^(nan|saba)\s+(tareekh|neeta)\s+(sa|tso|de)$/, intent: 'get_date', language: 'pashto' },
  { re: /^(bas|wudrega|tama|tama sha)$/, intent: 'stop', language: 'pashto' },
  { re: /^(salam|assalam o alaikum|salamoona)$/, intent: 'greeting', language: 'pashto' },
  { re: /^(.+?)\s+(ta|la)\s+call\s+(waka|oka)$/, intent: 'call_contact', language: 'pashto', nameGroup: 1 },
  // ---- Balochi (Roman + Arabic script) ----
  { re: /^(wakt|saat)\s+(che|cheye|ent)$/, intent: 'get_time', language: 'balochi' },
  { re: /^(marochi|bask|rochi)\s+(tareekh|date)\s+(che|ent)$/, intent: 'get_date', language: 'balochi' },
  { re: /^(bas|beest|tama)$/, intent: 'stop', language: 'balochi' },
  { re: /^(salam|assalam o alaikum|droth)$/, intent: 'greeting', language: 'balochi' },
  // ---- Punjabi (Roman, extending the existing PA pack) ----
  { re: /^(time|wela)\s+(ki|kinna|ki aa|ki hai)$/, intent: 'get_time', language: 'punjabi' },
  { re: /^(ajj|kal)\s+di\s+(tareekh|date)\s+(ki|ki aa|ki hai)$/, intent: 'get_date', language: 'punjabi' },
  { re: /^(bas|ruk|ruk ja|rukjo)$/, intent: 'stop', language: 'punjabi' },
  { re: /^(sat sri akal|sasriakal|salam|sat\s+sri\s+akal)$/, intent: 'greeting', language: 'punjabi' },
  { re: /^(.+?)\s+(nu|noon)\s+call\s+(karo|kar)$/, intent: 'call_contact', language: 'punjabi', nameGroup: 1 },
  // ---- G19 code-switching (Urdu-English mixed) ----
  { re: /^(time|waqt)\s+kya\s+hai$/, intent: 'get_time', language: 'mixed' },
  { re: /^(mera|meri)\s+kal\s+ka\s+meeting\s+kab\s+hai$/, intent: 'get_date', language: 'mixed' },
  { re: /^(kal\s+ka\s+)?meeting\s+kab\s+hai$/, intent: 'get_date', language: 'mixed' },
  { re: /^(call|phone)\s+karo\s+(.+)$/, intent: 'call_contact', language: 'mixed', nameGroup: 2 },
  { re: /^(.+?)\s+ko\s+call\s+karo$/, intent: 'call_contact', language: 'mixed', nameGroup: 1 },
  { re: /^(mera|meri)\s+meeting\s+kab\s+hai$/, intent: 'get_date', language: 'mixed' },
  { re: /^(stop|ruk\s+jao|bas)\s+karo$/, intent: 'stop', language: 'mixed' },
];

export function matchRegionalOrMixed(normalisedText: string): RegionalMatch | null {
  const text = normalisedText.trim();
  for (const p of P) {
    const m = text.match(p.re);
    if (!m) continue;
    if (p.intent === 'call_contact') {
      const name = (p.nameGroup === 2 ? m[2] : m[1] ?? m[2] ?? '').trim();
      if (!name) continue;
      return { intent: 'call_contact', name, language: p.language };
    }
    if (p.intent === 'get_date') {
      const dateWord = /\bkal\b/.test(text) ? 'kal' : /\baaj\b|\bajj\b|\bnan\b/.test(text) ? 'aaj' : undefined;
      return { intent: 'get_date', dateWord, language: p.language };
    }
    return { intent: p.intent, language: p.language };
  }
  return null;
}

export const REGIONAL_PACKS_NOTE =
  'Basic coverage only: time, date, stop, call and greeting in Sindhi, Pashto, Balochi and Punjabi (common phrasings). Full sentences in these languages are not yet understood.';
