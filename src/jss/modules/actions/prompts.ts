// @ts-nocheck
/**
 * Per-language prompts for the confirmation-gated actions
 * (call_contact, add_contact). These are ACTION prompts, not parser
 * replies — `replies.ts` (S6-owned) has no confirmation-prompt
 * templates, so the prompts live here, next to the actions that speak
 * them. Short, formulaic sentences; PA/HI are Roman (the same
 * convention as `replies.ts`); UR offers a Roman variant for Roman-Urdu
 * input. Every prompt is honest: a call is never claimed to have
 * connected, and a number is never invented.
 */
import type { LanguageId } from '../language/registry';
import type { ReplyVariant } from '../command-engine/replies';

/**
 * Confirmation prompt for a call to a saved contact.
 *
 * §AB number-on-ask (19 Nov 2026, Ali, binding): the prompt names the
 * saved contact ONLY — the number is never read out unasked. The
 * number is revealed only when the client explicitly asks for it
 * ("number kya hai?" / "number batao"), and it is visible in the
 * dialer the moment the call is confirmed. The `phoneDisplay`
 * parameter is gone: no caller passes a number any more.
 */
export function callConfirmationPrompt(
  name: string,
  diallingDefault: string,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  const dialNote = `Dialling default ${diallingDefault} applies only to numbers starting with 0.`;
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Main "${name}" ko call karoon? (${dialNote})`
        : `کیا میں "${name}" کو کال کروں؟ (${dialNote})`;
    case 'pa':
      return `Main "${name}" nu call karaan? (${dialNote})`;
    case 'hi':
      return `Kya main "${name}" ko call karoon? (${dialNote})`;
    case 'ar':
      return `هل أتصل بـ "${name}"؟ (${dialNote})`;
    case 'it':
      return `Chiamo "${name}"? (${dialNote})`;
    case 'en':
    default:
      return `Calling "${name}" — shall I? (${dialNote})`;
  }
}

export function addContactReadBackPrompt(
  name: string,
  phoneDisplay: string,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Save karoon: "${name}", number ${phoneDisplay}? Theek hai?`
        : `محفوظ کروں: "${name}"، نمبر ${phoneDisplay}؟ ٹھیک ہے؟`;
    case 'pa':
      return `Save karaan: "${name}", number ${phoneDisplay}? Theek hai?`;
    case 'hi':
      return `Save karoon: "${name}", number ${phoneDisplay}? Theek hai?`;
    case 'ar':
      return `هل أحفظ: "${name}"، الرقم ${phoneDisplay}؟`;
    case 'it':
      return `Salvo: "${name}", numero ${phoneDisplay}? Va bene?`;
    case 'en':
    default:
      return `Save contact "${name}" with number ${phoneDisplay}? Is that right?`;
  }
}

export function contactNotFoundMessage(
  name: string,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Mere paas "${name}" naam ka koi contact nahi hai — pehle Settings mein add kar lein.`
        : `میرے پاس "${name}" نام کا کوئی رابطہ نہیں ہے — پہلے سیٹنگز میں شامل کریں۔`;
    case 'pa':
      return `Mere kol "${name}" naa da koi contact nahi hai — pehlan Settings vich add karo.`;
    case 'hi':
      return `Mere paas "${name}" naam ka koi contact nahi hai — pehle Settings mein add karein.`;
    case 'ar':
      return `ليس لدي جهة اتصال باسم "${name}" — أضفها في الإعدادات أولا.`;
    case 'it':
      return `Non ho un contatto di nome "${name}" — aggiungilo prima in Impostazioni.`;
    case 'en':
    default:
      return `I don't have a contact called "${name}" — add them in Settings first.`;
  }
}

export function ambiguousContactMessage(
  names: string[],
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  const list = names.map((n) => `“${n}”`).join(', ');
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Is naam ke ${names.length} contacts hain: ${list} — kis ko call karoon?`
        : `اس نام کے ${names.length} رابطے ہیں: ${list} — کس کو کال کروں؟`;
    case 'pa':
      return `Is naa de ${names.length} contacts ne: ${list} — kis nu call karaan?`;
    case 'hi':
      return `Is naam ke ${names.length} contacts hain: ${list} — kis ko call karoon?`;
    case 'ar':
      return `وجدت ${names.length} جهات اتصال بهذا الاسم: ${list} — أي واحد أتصل به؟`;
    case 'it':
      return `Ho trovato ${names.length} contatti con questo nome: ${list} — quale chiamo?`;
    case 'en':
    default:
      return `I found ${names.length} contacts with that name: ${list} — which one?`;
  }
}

export function callDoneMessage(
  name: string,
  phoneDisplay: string,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  const note =
    'The call itself is handled by your phone — I can\'t hear whether it connected.';
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Dialer khol raha hoon: "${name}" (${phoneDisplay}). ${note}`
        : `ڈائلر کھول رہا ہوں: "${name}" (${phoneDisplay})۔ ${note}`;
    case 'pa':
      return `Dialer khol reha haan: "${name}" (${phoneDisplay}). ${note}`;
    case 'hi':
      return `Dialer khol raha hoon: "${name}" (${phoneDisplay}). ${note}`;
    case 'ar':
      return `أفتح تطبيق الاتصال: "${name}" (${phoneDisplay}). ${note}`;
    case 'it':
      return `Apro il dialer: "${name}" (${phoneDisplay}). ${note}`;
    case 'en':
    default:
      return `Opening the dialer for "${name}" (${phoneDisplay}). ${note}`;
  }
}

export function contactSavedMessage(
  name: string,
  phoneDisplay: string,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Save ho gaya: "${name}" (${phoneDisplay}).`
        : `محفوظ ہو گیا: "${name}" (${phoneDisplay})۔`;
    case 'pa':
      return `Save ho gaya: "${name}" (${phoneDisplay}).`;
    case 'hi':
      return `Save ho gaya: "${name}" (${phoneDisplay}).`;
    case 'ar':
      return `تم الحفظ: "${name}" (${phoneDisplay}).`;
    case 'it':
      return `Salvato: "${name}" (${phoneDisplay}).`;
    case 'en':
    default:
      return `Saved contact "${name}" (${phoneDisplay}).`;
  }
}

export function invalidPhoneMessage(
  phone: string,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `“${phone}” koi theek phone number nahi lagta — is mein kam az kam 7 hindse hone chahiye.`
        : `“${phone}” کوئی درست فون نمبر نہیں لگتا — اس میں کم از کم 7 ہندسے ہونے چاہیے۔`;
    case 'pa':
      return `“${phone}” koi theek phone number nahi lagda — is vich kam az kam 7 ank hone chahide ne.`;
    case 'hi':
      return `“${phone}” koi theek phone number nahi lagta — is mein kam se kam 7 ank hone chahiye.`;
    case 'ar':
      return `“${phone}” لا يبدو رقما صحيحا — يجب أن يحتوي على 7 أرقام على الأقل.`;
    case 'it':
      return `“${phone}” non sembra un numero valido — servono almeno 7 cifre.`;
    case 'en':
    default:
      return `“${phone}” doesn't look like a phone number — it needs at least 7 digits.`;
  }
}

export function duplicateContactMessage(
  name: string,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  switch (language) {
    case 'ur':
      return variant === 'roman'
        ? `Mere paas pehle se "${name}" naam ka contact hai.`
        : `میرے پاس پہلے سے "${name}" نام کا رابطہ ہے۔`;
    case 'pa':
      return `Mere kol pehlan ton "${name}" naa da contact hai.`;
    case 'hi':
      return `Mere paas pehle se "${name}" naam ka contact hai.`;
    case 'ar':
      return `لدي بالفعل جهة اتصال باسم "${name}".`;
    case 'it':
      return `Ho già un contatto di nome "${name}".`;
    case 'en':
    default:
      return `I already have a contact called "${name}".`;
  }
}
