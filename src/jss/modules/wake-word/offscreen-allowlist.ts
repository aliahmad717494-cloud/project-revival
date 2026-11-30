// @ts-nocheck
/**
 * Off-screen wake — limited-commands allowlist (§AH Stream 9, 20 Nov 2026,
 * Ali's binding rule, ~16:35 PKT).
 *
 * RULE: a turn that originates from a background / lock-screen wake may
 * execute ONLY allowlisted intents. Anything else gets a polite refusal
 * (turn the screen on / open the app) with NO side effect — no counter
 * consumed, no action started, no dial attempted.
 *
 * WHERE IT IS ENFORCED: `processTurn` in
 * src/modules/conversation/turn.ts is the single choke point — every
 * local action (registry step 4), the AI route (step 5), custom
 * commands, shortcuts, and the call / dial confirmation flows pass
 * through it. The server does NOT dispatch voice actions (its
 * 'offscreen-wake' key is only a settings opt-in question), so there
 * is no second choke point to guard. The allowlist itself is checked
 * against the parsed intent kind, never against raw text.
 *
 * DEFAULT ALLOWLIST — exactly what Ali named, nothing else:
 *  - 'answer_call'    — pick up a ringing call (default-dialer bridge)
 *  - 'dial_number'    — dial a dictated number, ONLY after the
 *                        existing read-back + explicit yes (§Z); the
 *                        read-back IS the confirmation, there is never
 *                        a dial without it
 *  - 'tool_flashlight' — flashlight on / off (APK torch, §AG tool #46)
 * Deliberately NOT in the default: 'call_contact' (call a saved contact
 * — Ali can add it in one tap from the Admin Panel; its confirmation +
 * channel question also satisfies "never dial without confirmation"),
 * 'end_call' / 'reject_call' (only pickup was named), 'stop',
 * 'get_time' / 'get_date', 'greeting', and every other intent.
 *
 * ADMIN-SETTABLE: the list lives in the existing `app_settings` table
 * (key `offscreen_allowlist`, NO new migration — Stream 4 owns v33)
 * and is edited only through the admin API
 * (GET/PUT /api/v1/admin/offscreen-allowlist, admin-only + CSRF, every
 * change written to audit_log). It is NEVER silently expanded: the
 * client fetches it read-only (GET /api/v1/offscreen-allowlist) and any
 * stored value that is missing, corrupt, or contains an unknown kind
 * fails closed to the default below — never to "allow everything".
 *
 * TURN FLAG: `TurnInput.offScreen` is true only when the turn came from
 * a background-service wake — the APK's `wakeWordDetected` Capacitor
 * event (WakeWordService broadcast `com.ali.voiceagent.WAKE_WORD_DETECTED`,
 * MainActivity launch extra `wake_detected=true`) or a web Heed
 * detection while the document is hidden. An on-screen 'wake' turn
 * carries offScreen=false, exactly like a tap turn.
 */

import type { ParsedCommand } from '../command-engine/parser';
import type { LanguageId } from '../language/registry';
import type { ReplyVariant } from '../command-engine/replies';

/** app_settings key holding the allowlist JSON array (no migration). */
export const OFFSCREEN_ALLOWLIST_SETTING_KEY = 'offscreen_allowlist';

/** The pending-confirmation action for the "shall I open the app?" offer. */
export const OFFSCREEN_OPEN_APP_ACTION = 'offscreen_open_app';

/**
 * The default allowlist — exactly the three commands Ali named.
 * Order is the order the Admin Panel lists them.
 */
export const DEFAULT_OFFSCREEN_ALLOWLIST: readonly string[] = [
  'answer_call',
  'dial_number',
  'tool_flashlight',
];

/** One command the admin may add to the allowlist. */
export interface OffscreenAllowableCommand {
  kind: string;
  label: string;
  detail: string;
  /** True when executing it can place / answer a real phone call. */
  dials: boolean;
}

/**
 * The full catalogue the admin can pick from — small commands only.
 * Anything not in this list can never be allowlisted, even if an admin
 * POSTs it by hand: the server rejects unknown kinds with 400 and the
 * client sanitiser drops them.
 */
export const OFFSCREEN_ALLOWABLE_COMMANDS: readonly OffscreenAllowableCommand[] = [
  { kind: 'answer_call', label: 'Answer / pick up a ringing call', detail: 'Picks up via the default dialer (JssInCallService). The user talks — the agent never speaks into a SIM call.', dials: true },
  { kind: 'dial_number', label: 'Dial a dictated number', detail: 'Reads the dictated digits back first and dials only on an explicit yes (§Z). Never dials without the read-back + confirmation.', dials: true },
  { kind: 'tool_flashlight', label: 'Flashlight on / off', detail: 'APK torch via CameraManager (§AG tool #46). The web has no torch API, so on the web this answers honestly unavailable.', dials: false },
  { kind: 'call_contact', label: 'Call a saved contact', detail: 'Asks the confirmation + channel question first and never dials without a yes. Uses the counted §W handoff (10/day).', dials: true },
  { kind: 'reject_call', label: 'Reject a ringing call', detail: 'Rejects as busy via the default dialer.', dials: true },
  { kind: 'end_call', label: 'End the live call', detail: 'Ends the live call via the default dialer.', dials: true },
  { kind: 'who_is_calling', label: 'Who is calling?', detail: 'Reads out the ringing / live caller name. Asks nothing, dials nothing.', dials: false },
  { kind: 'hold_call', label: 'Hold the live call', detail: 'Puts the live call on hold via the default dialer.', dials: true },
  { kind: 'resume_call', label: 'Resume the held call', detail: 'Resumes the held call via the default dialer.', dials: true },
  { kind: 'speaker_on', label: 'Speakerphone on', detail: 'Turns the call speakerphone on.', dials: false },
  { kind: 'speaker_off', label: 'Speakerphone off', detail: 'Turns the call speakerphone off.', dials: false },
  { kind: 'mute_call', label: 'Mute the call', detail: 'Mutes the call microphone.', dials: false },
  { kind: 'unmute_call', label: 'Unmute the call', detail: 'Unmutes the call microphone.', dials: false },
  { kind: 'get_missed_calls', label: 'Missed calls', detail: 'Reads the missed-calls list from the dialer.', dials: false },
  { kind: 'stop', label: 'Stop', detail: 'Stops the current reply / listening. No action runs.', dials: false },
];

const KNOWN_KINDS = new Set(OFFSCREEN_ALLOWABLE_COMMANDS.map((c) => c.kind));

/** True when a kind is in the known catalogue (i.e. it may be allowlisted at all). */
export function isKnownOffscreenKind(kind: string): boolean {
  return KNOWN_KINDS.has(kind);
}

/**
 * Sanitize a stored / fetched allowlist. Unknown kinds, non-strings,
 * and duplicates are dropped. A missing / non-array value, or a
 * non-empty list that cleans to nothing (all junk), fails closed to
 * the DEFAULT — never to "allow everything". An explicitly saved
 * empty list is honoured (the admin chose "nothing works off-screen");
 * the server is the only place emptiness is meaningful, and it
 * validates before saving.
 */
export function sanitizeOffscreenAllowlist(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [...DEFAULT_OFFSCREEN_ALLOWLIST];
  const cleaned: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const kind = entry.trim();
    if (!kind || !KNOWN_KINDS.has(kind)) continue;
    if (!cleaned.includes(kind)) cleaned.push(kind);
  }
  if (cleaned.length > 0) return cleaned;
  return value.length === 0 ? [] : [...DEFAULT_OFFSCREEN_ALLOWLIST];
}

/** True when this intent kind may execute on an off-screen turn. */
export function isOffscreenAllowed(
  kind: ParsedCommand['kind'] | string,
  allowlist: readonly string[] = DEFAULT_OFFSCREEN_ALLOWLIST,
): boolean {
  return allowlist.includes(kind as string);
}

/** True when a pending-confirmation action may complete on an off-screen turn. */
export function isOffscreenAllowedPendingAction(
  action: string,
  allowlist: readonly string[] = DEFAULT_OFFSCREEN_ALLOWLIST,
): boolean {
  if (action === OFFSCREEN_OPEN_APP_ACTION) return true;
  // Pending actions are intent kinds ('dial_number', 'call_contact', …).
  return isOffscreenAllowed(action, allowlist);
}

/* ------------------------------------------------------------------ */
/* Refusal reply — polite, in the user's language. The refusal is    */
/* the whole answer: it names what IS allowed off-screen, asks the    */
/* user to turn the screen on / open the app, and offers to open the  */
/* app (answered by a yes to the offscreen_open_app pending offer).   */
/* ------------------------------------------------------------------ */

const OFFSCREEN_REFUSAL: Record<LanguageId, { script: string; roman?: string }> = {
  en: {
    script:
      'The screen is off, so I can only do small things right now — answer a call, dial a number, or switch the flashlight. ' +
      'For anything else, please turn the screen on or open the app. Shall I open the app for you?',
  },
  ur: {
    script:
      'اسکرین بند ہے، اس لیے میں ابھی صرف چھوٹے کام کر سکتا ہوں — کال اٹھانا، نمبر ڈائل کرنا، یا ٹارچ آن یا آف کرنا۔ ' +
      'کسی اور کام کے لیے براہ کرم اسکرین آن کریں یا ایپ کھولیں۔ کیا میں آپ کے لیے ایپ کھول دوں؟',
    roman:
      'Screen band hai, is liye main abhi sirf chhotay kaam kar sakta hoon — call uthana, number dial karna, ya torch on ya off karna. ' +
      'Kisi aur kaam ke liye please screen on karein ya app kholein. Kya main aap ke liye app khol doon?',
  },
  pa: {
    script:
      'Screen band hai, is layi main hun sirf chhotay kamm kar sakda haan — call uthana, number dial karna, ya torch on ya off karna. ' +
      'Kisi hor kamm layi please screen on karo ya app kholo. Ki main app khol davan?',
  },
  hi: {
    script:
      'Screen band hai, is liye main abhi sirf chhotay kaam kar sakta hoon — call uthana, number dial karna, ya torch on ya off karna. ' +
      'Kisi aur kaam ke liye please screen on karein ya app kholein. Kya main app khol doon?',
  },
  ar: {
    script:
      'الشاشة مغلقة، لذا لا أستطيع الآن إلا القيام بأشياء صغيرة — الرد على مكالمة، أو الاتصال برقم، أو تشغيل المصباح أو إيقافه. ' +
      'لأي شيء آخر، يرجى تشغيل الشاشة أو فتح التطبيق. هل أفتح التطبيق لك؟',
  },
  it: {
    script:
      'Lo schermo è spento, quindi per ora posso fare solo piccole cose — rispondere a una chiamata, comporre un numero o accendere/spegnere la torcia. ' +
      'Per qualsiasi altra cosa, accendi lo schermo o apri l’app. Vuoi che apra l’app per te?',
  },
};

/** The off-screen refusal in the turn's language (Roman Urdu when variant is 'roman'). */
export function offscreenRefusalReply(language: LanguageId, variant: ReplyVariant): string {
  const entry = OFFSCREEN_REFUSAL[language] ?? OFFSCREEN_REFUSAL.en;
  if (variant === 'roman' && entry.roman) return entry.roman;
  return entry.script;
}

/** Shorter refusal used when a pending (non-allowlisted) flow is answered off-screen. */
const OFFSCREEN_PENDING_REFUSAL: Record<LanguageId, { script: string; roman?: string }> = {
  en: {
    script:
      'That needs the screen on — off-screen I can only answer a call, dial a number, or switch the flashlight. ' +
      'Open the app and ask again, and I will do it.',
  },
  ur: {
    script:
      'اس کے لیے اسکرین آن ہونا ضروری ہے — اسکرین بند ہونے پر میں صرف کال اٹھا سکتا ہوں، نمبر ڈائل کر سکتا ہوں، یا ٹارچ آن/آف کر سکتا ہوں۔ ' +
      'ایپ کھول کر دوبارہ پوچھیں، میں کر دوں گا۔',
    roman:
      'Is ke liye screen on hona zaroori hai — screen band honay par main sirf call utha sakta hoon, number dial kar sakta hoon, ya torch on/off kar sakta hoon. ' +
      'App khol kar dobara poochein, main kar doon ga.',
  },
  pa: {
    script:
      'Is layi screen on honi zaroori hai — screen band hon te main sirf call utha sakda haan, number dial kar sakda haan, ya torch on/off kar sakda haan. ' +
      'App khol ke dobara puchho, main kar davanga.',
  },
  hi: {
    script:
      'Is ke liye screen on hona zaroori hai — screen band honay par main sirf call utha sakta hoon, number dial kar sakta hoon, ya torch on/off kar sakta hoon. ' +
      'App khol kar dobara poochein, main kar doon ga.',
  },
  ar: {
    script:
      'هذا يتطلب تشغيل الشاشة — والشاشة مغلقة لا أستطيع إلا الرد على مكالمة، أو الاتصال برقم، أو تشغيل المصباح أو إيقافه. ' +
      'افتح التطبيق واسأل مجددا وسأفعل ذلك.',
  },
  it: {
    script:
      'Per questo serve lo schermo acceso — a schermo spento posso solo rispondere a una chiamata, comporre un numero o accendere/spegnere la torcia. ' +
      'Apri l’app e chiedimelo di nuovo, e lo farò.',
  },
};

/** The pending-flow refusal in the turn's language. */
export function offscreenPendingRefusalReply(language: LanguageId, variant: ReplyVariant): string {
  const entry = OFFSCREEN_PENDING_REFUSAL[language] ?? OFFSCREEN_PENDING_REFUSAL.en;
  if (variant === 'roman' && entry.roman) return entry.roman;
  return entry.script;
}

/** Reply when the app was opened from the off-screen offer. */
const APP_OPENED: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: 'The app is open — what would you like me to do?' },
  ur: { script: 'ایپ کھل گئی ہے — آپ کیا کروانا چاہتے ہیں؟', roman: 'App khul gayi hai — aap kya karwana chahte hain?' },
  pa: { script: 'App khul gayi hai — tusi ki karwana chahunde ho?' },
  hi: { script: 'App khul gayi hai — aap kya karwana chahte hain?' },
  ar: { script: 'تم فتح التطبيق — ماذا تريد أن أفعل؟' },
  it: { script: 'L’app è aperta — cosa vuoi che faccia?' },
};

/** Reply when the app could not be opened from the off-screen offer (web / no bridge). */
const APP_OPEN_FAILED: Record<LanguageId, { script: string; roman?: string }> = {
  en: { script: 'I could not open the app from here — please tap the app icon to open it.' },
  ur: { script: 'میں یہاں سے ایپ نہیں کھول سکا — براہ کرم ایپ کا آئیکن دبا کر کھولیں۔', roman: 'Main yahan se app nahi khol saka — please app ka icon daba kar kholein.' },
  pa: { script: 'Main itthon app nahi khol sakya — please app da icon dab ke kholo.' },
  hi: { script: 'Main yahan se app nahi khol saka — please app ka icon daba kar kholein.' },
  ar: { script: 'تعذر علي فتح التطبيق من هنا — يرجى النقر على أيقونة التطبيق لفتحه.' },
  it: { script: 'Non sono riuscito ad aprire l’app da qui — tocca l’icona dell’app per aprirla.' },
};

export function offscreenAppOpenedReply(language: LanguageId, variant: ReplyVariant): string {
  const entry = APP_OPENED[language] ?? APP_OPENED.en;
  if (variant === 'roman' && entry.roman) return entry.roman;
  return entry.script;
}

export function offscreenAppOpenFailedReply(language: LanguageId, variant: ReplyVariant): string {
  const entry = APP_OPEN_FAILED[language] ?? APP_OPEN_FAILED.en;
  if (variant === 'roman' && entry.roman) return entry.roman;
  return entry.script;
}
