// @ts-nocheck
/**
 * Dictated-number digit parsing for the dial flow (backlog §Z, 19 Nov 2026).
 *
 * "Hey Ali, dial karo" → the user dictates digits, the agent reads them
 * back, the user confirms, the agent dials. Speech recognition returns
 * digits ("0300 1234567"), digit words ("zero three zero zero ...") or a
 * mix — and in Roman Urdu / Urdu script too. This module turns any of
 * those into a digit string, or says why it cannot:
 *
 * - EN digit words zero–nine (+ "oh"), Roman-Urdu digit words
 *   (sifar/aik/do/teen/chaar/paanch/chhe/saat/aath/nau), Urdu-script
 *   digit words (صفر/ایک/دو/تین/چار/پانچ/چھ/سات/آٹھ/نو), and typed or
 *   pasted digits (ASCII, Eastern Arabic ۰–۹, Arabic-Indic ٠–٩,
 *   Devanagari ०–९ — all folded to ASCII).
 * - "double three" / "triple zero" (and Roman-Urdu "do dafa teen"?) —
 *   a repeated digit is unambiguous, so it is accepted: "double three"
 *   is 33. ("do dafa" is NOT accepted: "do" on its own is the digit 2,
 *   so "do dafa teen" cannot be told apart from the digits 2 … 3.)
 * - Tens/teens compositions are accepted where the digits are the
 *   same either way: "thirty one" is 31, "twelve" is 12, "twenty" is
 *   20 — whether the speaker meant a group or two digits, the digit
 *   string is identical.
 * - Grouped scale words are AMBIGUOUS and are never guessed:
 *   "zero three hundred" could be 0300 or 03 + 300 — the result is
 *   `ambiguous_group` and the caller asks the user to dictate digit
 *   by digit. ("hundred" / "thousand" / "lakh" / "sau" / "hazaar" /
 *   "sau" triggers this; a scale word anywhere in the utterance
 *   poisons the whole dictation.)
 * - Validation is the same bar as the contacts module: 7–15 digits.
 *   Shorter / longer / no digits at all are rejected with a reason —
 *   a short or garbled dictation is never dialled.
 *
 * Pure functions, no I/O. The older `parseDictatedNumber` in
 * contacts.ts is untouched (not this stream's file); this parser is
 * the dial flow's stricter replacement — it adds script digit words,
 * double/triple, tens composition and the ambiguous-group refusal.
 */

export type DialledDigits =
  | { ok: true; digits: string }
  | { ok: false; reason: 'no_digits' | 'too_short' | 'too_long' | 'ambiguous_group'; detail: string; heardDigits: string };

/** Same bar as contacts.MIN_PHONE_DIGITS / the 15-digit E.164 cap. */
export const DIAL_MIN_DIGITS = 7;
export const DIAL_MAX_DIGITS = 15;

/** Single-digit words → one digit. Keys are lowercase; script keys are
 *  in normalised form (see foldScriptDigits — آ is folded to ا). */
const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', o: '0',
  one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9',
  sifar: '0', safar: '0', ek: '1', aik: '1', do: '2', teen: '3',
  chaar: '4', char: '4', paanch: '5', panch: '5', chhe: '6', che: '6',
  saat: '7', sat: '7', aath: '8', ath: '8', nau: '9', naw: '9',
  // Urdu script (normalised: آ → ا, ة → ہ, ي → ی, ك → ک — so 'آٹھ' is
  // stored here as 'اٹھ', matching what foldDialText produces).
  صفر: '0', ایک: '1', دو: '2', تین: '3', چار: '4', پانچ: '5',
  چھ: '6', سات: '7', اٹھ: '8', نو: '9',
  // Hindi (Devanagari) digit words.
  शून्य: '0', एक: '1', दो: '2', तीन: '3', चार: '4', पाँच: '5',
  छह: '6', सात: '7', आठ: '8', नौ: '9',
};

/** Ten / teen words → exactly two digits. Composition is safe: the
 *  digit string is the same whether the speaker meant a group ("thirty
 *  one" = 31) or two digits ("three one" = 31). */
const TENS_WORDS: Record<string, string> = {
  ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14',
  fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19',
  twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60',
  seventy: '70', eighty: '80', ninety: '90',
  dus: '10', das: '10', gyarah: '11', barah: '12', terah: '13',
  chaudah: '14', pandrah: '15', solah: '16', satrah: '17', atharah: '18',
  unnees: '19', bees: '20', tees: '30',
  دس: '10', گیارہ: '11', بارہ: '12', تیرہ: '13', چودہ: '14',
  پندرہ: '15', سولہ: '16', سترہ: '17', اٹھارہ: '18', انیس: '19', بیس: '20', تیس: '30',
};

/** A tens word followed by a ones word ("thirty one" → 31). */
const TENS_BASE: Record<string, string> = {
  twenty: '2', thirty: '3', forty: '4', fifty: '5', sixty: '6',
  seventy: '7', eighty: '8', ninety: '9',
};

/** Words that make a dictation ambiguous — a scale word anywhere
 *  poisons the whole utterance (see the module header). */
const AMBIGUOUS_GROUP_WORDS = new Set([
  'hundred', 'thousand', 'lakh', 'lac', 'crore',
  'sau', 'sou', 'hazaar', 'hazar',
  'سو', 'ہزار', 'لاکھ', 'کروڑ',
  'सौ', 'हज़ार', 'हजार', 'लाख',
]);

const REPEAT_WORDS: Record<string, number> = {
  double: 2, triple: 3, quadruple: 4,
  doublee: 2,
};

/** Fold non-Latin decimal digits to ASCII, and normalise Arabic-script
 *  spelling for matching only (أ/آ → ا, ة → ہ, ي → ی, ك → ک — the same
 *  fold the parser's normalizeScriptText applies). */
export function foldDialText(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u0A66-\u0A6F]/g, (d) => String(d.charCodeAt(0) - 0x0A66))
    .replace(/[أآٱ]/g, 'ا')
    .replace(/ة/g, 'ہ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک');
}

/**
 * Parse dictated / typed digits out of free text.
 *
 * Non-digit words are ignored — the dictation is the digit/word run
 * inside the sentence ("mera number zero three ..." still yields the
 * digits). A leading '+' is kept (an international number the user
 * typed); the dialling rule in normalizePhoneForDial applies at
 * handoff. Returns the digit string, or a reason the caller turns
 * into a re-ask — never a guessed number.
 */
export function parseDialledDigits(text: string): DialledDigits {
  const folded = foldDialText(text);
  const lower = folded.toLowerCase();
  // A leading '+' (typed international number) survives the token
  // split: remember it, strip it, re-attach at the end.
  let hasPlus = /^\s*\+/.test(folded) || /(?:^|\s)\+/.test(folded);
  const tokens = lower
    .replace(/[^\p{L}\p{N}\s+]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.some((t) => AMBIGUOUS_GROUP_WORDS.has(t))) {
    return {
      ok: false,
      reason: 'ambiguous_group',
      detail: 'Grouped numbers like "three hundred" can mean more than one digit string — please say the number digit by digit.',
      heardDigits: '',
    };
  }

  let digits = '';
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    // A run of ASCII digits ("0300", "1234567") — kept whole. A
    // leading '+' on the run ("+92") marks an international number
    // typed by the user; the '+' is re-attached at the end.
    const bareDigits = token.startsWith('+') ? token.slice(1) : token;
    if (bareDigits && /^\d+$/.test(bareDigits)) {
      if (token.startsWith('+')) hasPlus = true;
      digits += bareDigits;
      i += 1;
      continue;
    }
    // "double three" / "triple zero" — a repeated digit, unambiguous.
    if (REPEAT_WORDS[token] !== undefined && i + 1 < tokens.length) {
      const next = tokens[i + 1]!;
      const d = DIGIT_WORDS[next];
      if (d !== undefined) {
        digits += d.repeat(REPEAT_WORDS[token]!);
        i += 2;
        continue;
      }
    }
    // Tens + ones ("thirty one" → 31) or a bare tens/teen word.
    if (TENS_BASE[token] !== undefined && i + 1 < tokens.length) {
      const next = tokens[i + 1]!;
      const ones = DIGIT_WORDS[next];
      if (ones !== undefined) {
        digits += TENS_BASE[token]! + ones;
        i += 2;
        continue;
      }
    }
    if (TENS_WORDS[token] !== undefined) {
      digits += TENS_WORDS[token]!;
      i += 1;
      continue;
    }
    if (DIGIT_WORDS[token] !== undefined) {
      digits += DIGIT_WORDS[token]!;
      i += 1;
      continue;
    }
    // Anything else (command words, names, filler) is ignored.
    i += 1;
  }

  if (!digits) {
    return { ok: false, reason: 'no_digits', detail: 'I could not hear any digits in that — please say the number digit by digit.', heardDigits: '' };
  }
  if (digits.length < DIAL_MIN_DIGITS) {
    return {
      ok: false,
      reason: 'too_short',
      detail: `I could only hear ${digits.length} digits — a phone number needs at least ${DIAL_MIN_DIGITS}. Please say the full number again.`,
      heardDigits: digits,
    };
  }
  if (digits.length > DIAL_MAX_DIGITS) {
    return {
      ok: false,
      reason: 'too_long',
      detail: `That sounds like ${digits.length} digits, which is too many for a phone number — please say it again slowly, digit by digit.`,
      heardDigits: digits,
    };
  }
  return { ok: true, digits: hasPlus && !digits.startsWith('+') ? `+${digits}` : digits };
}

/** True when the text contains a grouped scale word — the caller asks
 *  for digit-by-digit dictation instead of guessing. */
export function hasAmbiguousGroup(text: string): boolean {
  const tokens = foldDialText(text).toLowerCase().replace(/[^\p{L}\p{N}\s+]/gu, ' ').split(/\s+/).filter(Boolean);
  return tokens.some((t) => AMBIGUOUS_GROUP_WORDS.has(t));
}
