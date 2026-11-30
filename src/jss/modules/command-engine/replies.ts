// @ts-nocheck
/** Per-language reply templates (ULTIMATE MASTER, Stream S6).
 *
 * `describeCommand` in parser.ts currently returns inline English
 * strings for every intent, in every language. THIS module is the
 * replacement: one template table per language, keyed by intent kind.
 * This stream does NOT edit parser.ts (conversation / integration
 * stream owns it) — see INTEGRATION NOTE in the stream report for the
 * one-line swap that routes `describeCommand` through here.
 *
 * Rules (binding):
 * - Every template exists in EN. EN strings below are BYTE-IDENTICAL to
 *   the current describeCommand outputs, so the swap is behaviour-
 *   preserving for English — EXCEPT `get_date` (16 Nov 2026, Stream 9):
 *   it now says "The date is …" instead of "Today is …", because the
 *   dateText slot can carry a non-today date (bare-date follow-ups like
 *   "aur parso?"). The action in modules/actions/get-date.ts already
 *   distinguishes ("That date is …" vs "Today is …"); the turn path
 *   routes through describeReply, so the template had to stop saying
 *   "today" for every date.
 * - UR (Roman + Urdu script) reaches full parity for the 9 intents.
 * - A missing template in another language falls back to EN — never a
 *   crash, never an empty reply. `getReply()` reports the fallback so
 *   the caller can show the one-time note (see `fallbackNotice()`).
 * - No template ever claims a TXS action was done. "Not connected"
 *   wording is preserved in every language for the TXS kinds that
 *   really are unconnected (create_task, create_calendar_event,
 *   get_daily_summary, …). `set_alarm` / `start_focus` are the
 *   exceptions: the alarm is real and focus falls back to a local
 *   timer, so all 7 tables say so (§AG Stream 2 for EN/UR/Roman,
 *   §AH Stream 6 for PA/HI/AR/IT).
 * - `get_time` / `get_date` templates take the device-clock value from
 *   the command (`timeText` / `dateText` slots, filled by the
 *   conversation stream) — the templates never invent a time or date.
 */
import type { ParsedCommand } from './parser';
import type { LanguageId } from '../language/registry';
import { LANGUAGE_REGISTRY } from '../language/registry';
import { addressPrefix } from '../voice/greeting';
import { getDialerString } from '../../dialer/dialer-strings';
import { TOOLS_S2_STRINGS } from '../actions/tools-s2-strings';
import { TOOLS_S3_STRINGS } from '../actions/tools-s3-strings';
import { TOOLS_S4_STRINGS, fillToolReply } from '../actions/tools-s4-strings';
import { TOOLS_S5_STRINGS } from '../actions/tools-s5-strings';

export type ReplyCommand =
  // `dial_number` (§Z) is deliberately NOT a reply-template kind:
  // the dial flow speaks through the dedicated dial*Reply helpers
  // below (read-back IS the confirmation), never through
  // describeReply — so the template tables stay exactly the kinds
  // the existing reply tests enumerate.
  | Exclude<ParsedCommand, { kind: 'dial_number' }>
  | { kind: 'get_time'; timeText?: string }
  | { kind: 'get_date'; dateText?: string }
  | { kind: 'call_contact'; name: string }
  | { kind: 'add_contact'; name: string; phone: string }
  | { kind: 'stop' }
  | { kind: 'wait' };

export type ReplyKind = ReplyCommand['kind'];

export const REPLY_KINDS: ReplyKind[] = [
  'create_task', 'create_reminder', 'set_alarm', 'create_calendar_event',
  'get_weather', 'get_dollar_price', 'open_app', 'get_fuel_price', 'start_focus', 'get_daily_summary',
  'get_txs_overview',
  'get_prayer_times', 'greeting', 'get_time', 'get_date',
  'call_contact', 'add_contact', 'whatsapp_1to1', 'youtube_search',
  'whatsapp_message_digest', 'whatsapp_message_lookup', 'scroll_feed', 'get_reel_count',
  'answer_call', 'reject_call', 'end_call', 'who_is_calling',
  'hold_call', 'resume_call', 'speaker_on', 'speaker_off',
  'mute_call', 'unmute_call', 'get_missed_calls',
  'stop', 'wait', 'unknown',
];

export type ReplyVariant = 'script' | 'roman';

export interface ReplySlots {
  title?: string;
  text?: string;
  whenText?: string | null;
  timeText?: string | null;
  dateText?: string | null;
  place?: string | null;
  fuel?: string | null;
  minutes?: number | null;
  name?: string;
  phone?: string;
  direction?: string;
  query?: string;
  /** §AG tools: which tool to open (open_tool) / flashlight on-off. */
  tool?: string;
  on?: boolean;
  /** §AL open_app: the app's display label (e.g. "TikTok"). */
  app?: string;
  /** Master Upgrade Phase 5: spoken navigation destination (place name). */
  destination?: string;
}

function slotsOf(cmd: ReplyCommand): ReplySlots {
  const s: ReplySlots = {};
  if ('title' in cmd) s.title = cmd.title;
  if ('text' in cmd && typeof cmd.text === 'string') s.text = cmd.text;
  if ('whenText' in cmd) s.whenText = cmd.whenText;
  if ('timeText' in cmd) s.timeText = cmd.timeText;
  if ('dateText' in cmd) s.dateText = cmd.dateText;
  if ('place' in cmd) s.place = cmd.place;
  if ('fuel' in cmd) s.fuel = cmd.fuel;
  if ('minutes' in cmd) s.minutes = cmd.minutes;
  if ('name' in cmd && typeof cmd.name === 'string') s.name = cmd.name;
  if ('phone' in cmd && typeof cmd.phone === 'string') s.phone = cmd.phone;
  if ('direction' in cmd && typeof cmd.direction === 'string') s.direction = cmd.direction;
  if ('query' in cmd && typeof cmd.query === 'string') s.query = cmd.query;
  if ('tool' in cmd && typeof cmd.tool === 'string') s.tool = cmd.tool;
  if ('on' in cmd && typeof cmd.on === 'boolean') s.on = cmd.on;
  if ('entry' in cmd && cmd.entry && typeof cmd.entry === 'object' && 'label' in cmd.entry
    && typeof (cmd.entry as { label?: unknown }).label === 'string') {
    s.app = (cmd.entry as { label: string }).label;
  }
  if ('destination' in cmd && typeof cmd.destination === 'string') s.destination = cmd.destination;
  return s;
}

/** A template table may omit kinds (Partial): the §AG tool kinds
 *  live in the stream string modules (see toolReplyText below) and
 *  PA/HI/AR/IT fall back to EN for them — never an empty reply. */
export type ReplyTemplateTable = { [K in ReplyKind]?: (s: ReplySlots) => string };

const EN: ReplyTemplateTable = {
  // Byte-identical to parser.ts describeCommand (current behaviour).
  greeting: () => 'Hello! I heard you. Tap the microphone and tell me what to do — for example, “create task buy milk”.',
  create_task: (s) => `Understood: create task “${s.title}”. Task creation in TXS / Tempo is not connected yet (Phase 4), so I have not saved this anywhere.`,
  create_reminder: (s) => `Understood: reminder “${s.text}”${s.whenText ? ` at ${s.whenText}` : ''}. Reminders are saved locally only in this Phase 1 build — TXS sync is not connected yet.`,
  set_alarm: (s) => `Alarm set for ${s.timeText ?? 'the time you asked'}. It will ring then — on the web keep the tab open; in the app it rings in the background too.`,
  create_calendar_event: (s) => `Understood: calendar event “${s.title}”. Calendar connection to TXS / Tempo is not live yet.`,
  get_weather: (s) => `Understood: weather${s.place ? ` in ${s.place}` : ''}. Live weather lookup is not connected yet — no invented forecast.`,
  get_dollar_price: () => 'Understood: dollar price — checking the live USD to PKR rate.',
  open_app: (s) => `Understood: open ${s.app ?? 'that app'}.`,
  get_fuel_price: (s) => `Understood: fuel price${s.fuel ? ` for ${s.fuel}` : ''}. Live fuel prices are not connected yet — no invented price.`,
  start_focus: (s) => `TXS is not connected, so I started a local focus timer on this device instead${s.minutes ? ` for ${s.minutes} minutes` : ''}.`,
  get_daily_summary: () => 'Understood: daily summary. TXS / Tempo summary is not connected yet.',
  get_txs_overview: () => 'Understood: TXS day. Your Tempo state comes from the TXS / Tempo connection.',
  get_prayer_times: (s) => `Understood: prayer times${s.place ? ` in ${s.place}` : ''}. Live prayer times are not connected yet — no invented timetable.`,
  get_time: (s) => (s.timeText ? `The time is ${s.timeText}.` : 'I can tell you the time from this device’s clock.'),
  get_date: (s) => (s.dateText ? `The date is ${s.dateText}.` : 'I can tell you the date from this device’s calendar.'),
  call_contact: (s) => `Understood: call “${s.name}”. I will read the number back for confirmation before dialling — say yes to confirm, or add the contact in Settings first if I do not have them.`,
  whatsapp_1to1: (s) => `Understood: open the WhatsApp chat${s.name ? ` for “${s.name}”` : s.phone ? ` for ${s.phone}` : ''}. I will open it and you send the message yourself — I never send WhatsApp messages.`,
  youtube_search: (s) => `Understood: YouTube search for “${s.query}”. I will show real results from YouTube — I never download a YouTube video.`,
  whatsapp_message_digest: () => 'Understood: who messaged on WhatsApp today — from the messages your phone synced, nothing invented.',
  whatsapp_message_lookup: (s) => `Understood: what “${s.name}” said on WhatsApp — from the messages your phone synced, nothing invented.`,
  scroll_feed: (s) => `Understood: scroll ${s.direction === 'back' ? 'back' : 'forward'} one item in the app on screen — only because you asked.`,
  get_reel_count: () => 'Understood: how many reels you have watched today (approximate count).',
  answer_call: () => getDialerString('en', 'answeredNote', {}),
  reject_call: () => getDialerString('en', 'rejectedNote', {}),
  end_call: () => getDialerString('en', 'endedNote', {}),
  who_is_calling: () => 'Understood: who is calling.',
  hold_call: () => getDialerString('en', 'heldNote', {}),
  resume_call: () => getDialerString('en', 'resumedNote', {}),
  speaker_on: () => getDialerString('en', 'speakerOnNote', {}),
  speaker_off: () => getDialerString('en', 'speakerOffNote', {}),
  mute_call: () => getDialerString('en', 'mutedNote', {}),
  unmute_call: () => getDialerString('en', 'unmutedNote', {}),
  get_missed_calls: () => 'Understood: your missed calls.',
  add_contact: (s) => `Understood: add contact “${s.name}” (${s.phone}). I will read the number back to you for confirmation before saving it.`,
  stop: () => 'Stopping. Listening for “Hey Ali” again.',
  wait: () => 'I’ll wait — take your time. I’m still listening, no need to say “Hey Ali” again.',
  unknown: () => 'I heard you, but I could not work out a command from that. Try “create task …”, “remind me to …”, or “what is the weather”.',
  // Hey Ali live navigation (Master Upgrade, Phase 5). These are
  // acknowledgements ONLY — turn.ts speaks the navigation action's
  // own message (live place / road distance / ETA / speed) instead.
  nav_where_am_i: () => 'Understood: where you are — checking your live GPS fix.',
  nav_track_start: () => 'Understood: track my location — starting live GPS tracking.',
  nav_track_stop: () => 'Understood: stop tracking my location.',
  nav_set_destination: (s) => `Understood: destination${s.destination ? ` “${s.destination}”` : ''} — looking it up and planning the road route.`,
  nav_how_far: (s) => `Understood: how far is${s.destination ? ` “${s.destination}”` : ' your destination'} — checking the live road distance.`,
  nav_eta: () => 'Understood: when you will arrive — checking the live route and your speed.',
  nav_speed: () => 'Understood: your current speed — checking the live GPS reading.',
};

// Urdu script (default variant for 'ur').
const UR: ReplyTemplateTable = {
  greeting: () => 'سلام! میں نے سن لیا۔ مائیکروفون دبائیں اور بتائیں کیا کرنا ہے — مثلاً "کام بناؤ دودھ لینا"۔',
  create_task: (s) => `سمجھ گیا: کام بناؤ "${s.title}"۔ TXS / Tempo میں ٹاسک بنانا ابھی منسلک نہیں ہے، اس لیے میں نے یہ کہیں محفوظ نہیں کیا۔`,
  create_reminder: (s) => `سمجھ گیا: یاد دہانی "${s.text}"${s.whenText ? ` — ${s.whenText}` : ''}۔ یاد دہانیاں اس بلڈ میں صرف مقامی طور پر محفوظ ہوتی ہیں — TXS سے مطابقت ابھی منسلک نہیں ہے۔`,
  set_alarm: (s) => `الارم لگ گیا${s.timeText ? ` — ${s.timeText} کے لیے` : ''}۔ مقررہ وقت پر بجے گا — ویب پر ٹیب کھلا رکھیں؛ ایپ میں بیک گراؤنڈ میں بھی بجے گا۔`,
  create_calendar_event: (s) => `سمجھ گیا: کیلنڈر ایونٹ "${s.title}"۔ TXS / Tempo سے کیلنڈر کنکشن ابھی لائیو نہیں ہے۔`,
  get_weather: (s) => `سمجھ گیا: موسم${s.place ? ` — ${s.place} میں` : ''}۔ لائیو موسم کی معلومات ابھی منسلک نہیں ہے — کوئی فرضی پیش گوئی نہیں۔`,
  get_dollar_price: () => 'سمجھ گیا: ڈالر کی قیمت — لائیو USD سے PKR ریٹ چیک کر رہا ہوں۔',
  open_app: (s) => `سمجھ گیا: ${s.app ?? 'وہ ایپ'} کھول رہا ہوں۔`,
  get_fuel_price: (s) => `سمجھ گیا: ایندھن کی قیمت${s.fuel ? ` — ${s.fuel}` : ''}۔ لائیو ایندھن کی قیمتیں ابھی منسلک نہیں ہیں — کوئی فرضی قیمت نہیں۔`,
  start_focus: (s) => `TXS منسلک نہیں ہے، اس لیے میں نے اس ڈیوائس پر لوکل فوکس ٹائمر شروع کر دیا${s.minutes ? ` — ${s.minutes} منٹ کے لیے` : ''}۔`,
  get_daily_summary: () => 'سمجھ گیا: روزانہ خلاصہ۔ TXS / Tempo کا خلاصہ ابھی منسلک نہیں ہے۔',
  get_txs_overview: () => 'سمجھ گیا: TXS دن۔ آپ کی Tempo حالت TXS / Tempo کنکشن سے آتی ہے۔',
  get_prayer_times: (s) => `سمجھ گیا: نماز کے اوقات${s.place ? ` — ${s.place} میں` : ''}۔ لائیو نماز کے اوقات ابھی منسلک نہیں ہیں — کوئی فرضی جدول نہیں۔`,
  get_time: (s) => (s.timeText ? `وقت ${s.timeText} ہے۔` : 'میں اس ڈیوائس کی گھڑی سے وقت بتا سکتا ہوں۔'),
  get_date: (s) => (s.dateText ? `تاریخ ${s.dateText} ہے۔` : 'میں اس ڈیوائس کے کیلنڈر سے تاریخ بتا سکتا ہوں۔'),
  call_contact: (s) => `سمجھ گیا: "${s.name}" کو کال کرو۔ ڈائل کرنے سے پہلے میں نمبر دہرا کر تصدیق کروں گا — تصدیق کے لیے ہاں کہیں، یا رابطہ پہلے سے موجود نہ ہو تو اسے سیٹنگز میں شامل کریں۔`,
  whatsapp_1to1: (s) => `سمجھ گیا: واٹس ایپ چیٹ کھولوں گا${s.name ? ` — "${s.name}" کی` : s.phone ? ` — ${s.phone} کی` : ''}. آپ خود پیغام بھیجیں گے — میں واٹس ایپ پیغام کبھی نہیں بھیجتا.`,
  youtube_search: (s) => `سمجھ گیا: یوٹیوب پر "${s.query}" تلاش کروں گا۔ میں یوٹیوب سے اصلی نتائج دکھاؤں گا — میں یوٹیوب ویڈیو کبھی ڈاؤن لوڈ نہیں کرتا۔`,
  whatsapp_message_digest: () => 'سمجھ گیا: آج واٹس ایپ پر کس کس کا میسج آیا — صرف ان پیغامات سے جو آپ کے فون نے سنک کیے ہیں، کچھ فرضی نہیں۔',
  whatsapp_message_lookup: (s) => `سمجھ گیا: "${s.name}" نے واٹس ایپ پر کیا کہا — صرف ان پیغامات سے جو آپ کے فون نے سنک کیے ہیں، کچھ فرضی نہیں۔`,
  scroll_feed: (s) => `سمجھ گیا: اسکرین والی ایپ میں ایک آئٹم ${s.direction === 'back' ? 'پیچھے' : 'آگے'} اسکرول کرتا ہوں — صرف اس لیے کہ آپ نے کہا۔`,
  get_reel_count: () => 'سمجھ گیا: آج آپ نے تقریباً کتنی ریلز دیکھی ہیں۔',
  answer_call: () => getDialerString('ur', 'answeredNote', {}),
  reject_call: () => getDialerString('ur', 'rejectedNote', {}),
  end_call: () => getDialerString('ur', 'endedNote', {}),
  who_is_calling: () => 'سمجھ گیا: کون کال کر رہا ہے۔',
  hold_call: () => getDialerString('ur', 'heldNote', {}),
  resume_call: () => getDialerString('ur', 'resumedNote', {}),
  speaker_on: () => getDialerString('ur', 'speakerOnNote', {}),
  speaker_off: () => getDialerString('ur', 'speakerOffNote', {}),
  mute_call: () => getDialerString('ur', 'mutedNote', {}),
  unmute_call: () => getDialerString('ur', 'unmutedNote', {}),
  get_missed_calls: () => 'سمجھ گیا: آپ کی مسڈ کالز۔',
  add_contact: (s) => `سمجھ گیا: رابطہ شامل کرو "${s.name}" (${s.phone})۔ محفوظ کرنے سے پہلے میں نمبر دہرا کر تصدیق کروں گا۔`,
  stop: () => 'رک گیا۔ میں دوبارہ "Hey Ali" سن رہا ہوں۔',
  wait: () => 'میں انتظار کروں گا — اپنا وقت لیں۔ میں اب بھی سن رہا ہوں، دوبارہ "Hey Ali" کہنے کی ضرورت نہیں۔',
  unknown: () => 'میں نے سن لیا، لیکن اس سے کوئی حکم سمجھ نہیں آیا۔ "کام بناؤ …" یا "مجھے یاد دلاؤ …" آزمائیں۔',
  // Hey Ali live navigation (Master Upgrade, Phase 5) — acknowledgements only.
  nav_where_am_i: () => 'سمجھ گیا: آپ کہاں ہیں — آپ کی لائیو GPS لوکیشن چیک کر رہا ہوں۔',
  nav_track_start: () => 'سمجھ گیا: میری لوکیشن ٹریک کرو — لائیو GPS ٹریکنگ شروع کر رہا ہوں۔',
  nav_track_stop: () => 'سمجھ گیا: لوکیشن ٹریکنگ بند کرو۔',
  nav_set_destination: (s) => `سمجھ گیا: منزل${s.destination ? ` "${s.destination}"` : ''} — تلاش کر رہا ہوں اور سڑک کا راستہ بنا رہا ہوں۔`,
  nav_how_far: (s) => `سمجھ گیا: منزل کتنی دور ہے${s.destination ? ` — "${s.destination}"` : ''} — لائیو سڑک کا فاصلہ چیک کر رہا ہوں۔`,
  nav_eta: () => 'سمجھ گیا: آپ کب پہنچیں گے — لائیو راستہ اور آپ کی رفتار چیک کر رہا ہوں۔',
  nav_speed: () => 'سمجھ گیا: آپ کی موجودہ رفتار — لائیو GPS ریڈنگ چیک کر رہا ہوں۔',
};

// Roman Urdu variant for 'ur' (same meaning, Latin script).
const UR_ROMAN: ReplyTemplateTable = {
  greeting: () => 'Salam! Main ne sun liya. Microphone dabayen aur batayen kya karna hai — masalan "kaam banao doodh lena".',
  create_task: (s) => `Samajh gaya: kaam banao "${s.title}". TXS / Tempo mein task banana abhi connected nahi hai, is liye main ne yeh kahin save nahi kiya.`,
  create_reminder: (s) => `Samajh gaya: yaad-dahani "${s.text}"${s.whenText ? ` — ${s.whenText}` : ''}. Yaad-dahaniyan is build mein sirf locally save hoti hain — TXS sync abhi connected nahi hai.`,
  set_alarm: (s) => `Alarm lag gaya${s.timeText ? ` — ${s.timeText} ke liye` : ''}. Muqarrar waqt par bajega — web par tab khula rakhain; app mein background mein bhi bajega.`,
  create_calendar_event: (s) => `Samajh gaya: calendar event "${s.title}". TXS / Tempo se calendar connection abhi live nahi hai.`,
  get_weather: (s) => `Samajh gaya: mosam${s.place ? ` — ${s.place} mein` : ''}. Live mosam ki maloomat abhi connected nahi hai — koi farzi pesh-goi nahi.`,
  get_dollar_price: () => 'Samajh gaya: dollar ki qeemat — live USD se PKR rate check kar raha hoon.',
  open_app: (s) => `Samajh gaya: ${s.app ?? 'woh app'} khol raha hoon.`,
  get_fuel_price: (s) => `Samajh gaya: fuel ki qeemat${s.fuel ? ` — ${s.fuel}` : ''}. Live fuel ki qeematein abhi connected nahi hain — koi farzi qeemat nahi.`,
  start_focus: (s) => `TXS connected nahi hai, is liye maine is device par local focus timer shuru kar diya${s.minutes ? ` — ${s.minutes} minute ke liye` : ''}.`,
  get_daily_summary: () => 'Samajh gaya: daily summary. TXS / Tempo ka summary abhi connected nahi hai.',
  get_txs_overview: () => 'Samajh gaya: TXS day. Aapki Tempo state TXS / Tempo connection se aati hai.',
  get_prayer_times: (s) => `Samajh gaya: namaz ke auqat${s.place ? ` — ${s.place} mein` : ''}. Live namaz ke auqat abhi connected nahi hain — koi farzi timetable nahi.`,
  get_time: (s) => (s.timeText ? `Waqt ${s.timeText} hai.` : 'Main is device ki ghadi se waqt bata sakta hoon.'),
  get_date: (s) => (s.dateText ? `Tareekh ${s.dateText} hai.` : 'Main is device ke calendar se tareekh bata sakta hoon.'),
  call_contact: (s) => `Samajh gaya: "${s.name}" ko call karo. Dial karne se pehle main number dohra kar tasdeeq karoon ga — tasdeeq ke liye haan kahen, ya contact pehle se maujood na ho to use Settings mein add karen.`,
  whatsapp_1to1: (s) => `Samajh gaya: WhatsApp chat kholoon ga${s.name ? ` — "${s.name}" ki` : s.phone ? ` — ${s.phone} ki` : ''}. Aap khud message bhejen ge — main WhatsApp message kabhi nahi bhejta.`,
  youtube_search: (s) => `Samajh gaya: YouTube par "${s.query}" search karoon ga. Main YouTube se asli results dikhaoon ga — main YouTube video kabhi download nahi karta.`,
  whatsapp_message_digest: () => 'Samajh gaya: aaj WhatsApp par kis kis ka message aaya — sirf un messages se jo aap ke phone ne sync kiye hain, kuch farzi nahi.',
  whatsapp_message_lookup: (s) => `Samajh gaya: "${s.name}" ne WhatsApp par kya kaha — sirf un messages se jo aap ke phone ne sync kiye hain, kuch farzi nahi.`,
  scroll_feed: (s) => `Samajh gaya: screen wali app mein aik item ${s.direction === 'back' ? 'peeche' : 'aagay'} scroll karta hoon — sirf is liye ke aap ne kaha.`,
  get_reel_count: () => 'Samajh gaya: aaj aap ne takreeban kitni reels dekhi hain.',
  answer_call: () => getDialerString('ur-roman', 'answeredNote', {}),
  reject_call: () => getDialerString('ur-roman', 'rejectedNote', {}),
  end_call: () => getDialerString('ur-roman', 'endedNote', {}),
  who_is_calling: () => 'Samajh gaya: kaun call kar raha hai.',
  hold_call: () => getDialerString('ur-roman', 'heldNote', {}),
  resume_call: () => getDialerString('ur-roman', 'resumedNote', {}),
  speaker_on: () => getDialerString('ur-roman', 'speakerOnNote', {}),
  speaker_off: () => getDialerString('ur-roman', 'speakerOffNote', {}),
  mute_call: () => getDialerString('ur-roman', 'mutedNote', {}),
  unmute_call: () => getDialerString('ur-roman', 'unmutedNote', {}),
  get_missed_calls: () => 'Samajh gaya: aap ki missed calls.',
  add_contact: (s) => `Samajh gaya: contact add karo "${s.name}" (${s.phone}). Save karne se pehle main number dohra kar tasdeeq karoon ga.`,
  stop: () => 'Ruk gaya. Main dobara "Hey Ali" sun raha hoon.',
  wait: () => 'Main intezar karoon ga — apna waqt lein. Main ab bhi sun raha hoon, dobara "Hey Ali" kehne ki zaroorat nahi.',
  unknown: () => 'Main ne sun liya, lekin is se koi hukm samajh nahi aaya. "Kaam banao …" ya "mujhe yaad dilao …" aazmayen.',
  // Hey Ali live navigation (Master Upgrade, Phase 5) — acknowledgements only.
  nav_where_am_i: () => 'Samajh gaya: aap kahan hain — aap ki live GPS location check kar raha hoon.',
  nav_track_start: () => 'Samajh gaya: meri location track karo — live GPS tracking shuru kar raha hoon.',
  nav_track_stop: () => 'Samajh gaya: location tracking band karo.',
  nav_set_destination: (s) => `Samajh gaya: manzil${s.destination ? ` "${s.destination}"` : ''} — talash kar raha hoon aur road ka rasta bana raha hoon.`,
  nav_how_far: (s) => `Samajh gaya: manzil kitni door hai${s.destination ? ` — "${s.destination}"` : ''} — live road distance check kar raha hoon.`,
  nav_eta: () => 'Samajh gaya: aap kab pahonchen ge — live rasta aur aap ki speed check kar raha hoon.',
  nav_speed: () => 'Samajh gaya: aap ki maujooda speed — live GPS reading check kar raha hoon.',
};

// Roman Punjabi replies. (Gurmukhi / Shahmukhi reply text is a
// documented gap — see the stream report. A script reply falls back to
// this Roman table, never to an empty string.)
const PA: ReplyTemplateTable = {
  greeting: () => 'Sat sri akal! Main sun leya. Microphone dabao te dasso ki karna hai — masalan "kamm banao doodh lena".',
  create_task: (s) => `Samajh gaya: kamm banao "${s.title}". TXS / Tempo vich task banana abhi connected nahi hai, is layi main eh kitte save nahi kitta.`,
  create_reminder: (s) => `Samajh gaya: yaad dila "${s.text}"${s.whenText ? ` — ${s.whenText}` : ''}. Yaad-dahaniyan is build vich sirf locally save hundiyan ne — TXS sync abhi connected nahi hai.`,
  set_alarm: (s) => `Alarm lag gaya${s.timeText ? ` — ${s.timeText} layi` : ''}. Muqarrar waqt te vajega — web te tab khulla rakho; app vich background vich vi vajega.`,
  create_calendar_event: (s) => `Samajh gaya: calendar event "${s.title}". TXS / Tempo naal calendar connection abhi live nahi hai.`,
  get_weather: (s) => `Samajh gaya: mausam${s.place ? ` — ${s.place} vich` : ''}. Live mausam di jaankari abhi connected nahi hai — koi farzi pesh-goi nahi.`,
  // §AL Stream 2: dollar price + open-app.
  get_dollar_price: () => 'Samajh gaya: dollar di qeemat — live USD to PKR rate check kar reha haan.',
  open_app: (s) => `Samajh gaya: ${s.app ?? 'oh app'} khol reha haan.`,
  get_fuel_price: (s) => `Samajh gaya: fuel da rate${s.fuel ? ` — ${s.fuel}` : ''}. Live fuel de rate abhi connected nahi ne — koi farzi rate nahi.`,
  start_focus: (s) => `TXS connected nahi hai, is layi main is device te local focus timer shuru kar ditta${s.minutes ? ` — ${s.minutes} minute layi` : ''}.`,
  get_daily_summary: () => 'Samajh gaya: ajj da summary. TXS / Tempo da summary abhi connected nahi hai.',
  get_txs_overview: () => 'Samajh gaya: TXS day. Tuhadi Tempo state TXS / Tempo connection to aundi hai.',
  get_prayer_times: (s) => `Samajh gaya: namaz da time${s.place ? ` — ${s.place} vich` : ''}. Live namaz da time abhi connected nahi hai — koi farzi timetable nahi.`,
  get_time: (s) => (s.timeText ? `Time ${s.timeText} hai.` : 'Main is device di ghadi ton time dass sakda haan.'),
  get_date: (s) => (s.dateText ? `Tareekh ${s.dateText} hai.` : 'Main is device de calendar ton tareekh dass sakda haan.'),
  call_contact: (s) => `Samajh gaya: "${s.name}" nu call karo. Dial karan ton pehlan main number dohra ke tasdeeq karanga — tasdeeq layi haan kaho, ya contact pehlan ton maujood na hove te use Settings vich add karo.`,
  whatsapp_1to1: (s) => `Samajh gaya: WhatsApp chat kholaan ga${s.name ? ` — "${s.name}" di` : s.phone ? ` — ${s.phone} di` : ''}. Tusi khud message bhejo ge — main WhatsApp message kadey nahi bhejda.`,
  youtube_search: (s) => `Samajh gaya: YouTube te "${s.query}" search karanga. Main YouTube ton asli results dikhavaanga — main YouTube video kadey download nahi karda.`,
  whatsapp_message_digest: () => 'Samajh gaya: ajj WhatsApp te kis kis da message aaya — sirf ohna messages ton jo tuhade phone ne sync kitte ne, kuch farzi nahi.',
  whatsapp_message_lookup: (s) => `Samajh gaya: "${s.name}" ne WhatsApp te ki keha — sirf ohna messages ton jo tuhade phone ne sync kitte ne, kuch farzi nahi.`,
  scroll_feed: (s) => `Samajh gaya: screen wali app vich ik item ${s.direction === 'back' ? 'pichhe' : 'agge'} scroll karda haan — sirf is layi ke tusi keha.`,
  get_reel_count: () => 'Samajh gaya: ajj tusi takreeban kinniyan reels vekhiyan ne.',
  answer_call: () => getDialerString('pa', 'answeredNote', {}),
  reject_call: () => getDialerString('pa', 'rejectedNote', {}),
  end_call: () => getDialerString('pa', 'endedNote', {}),
  who_is_calling: () => 'Samajh gaya: kaun call kar reha hai.',
  hold_call: () => getDialerString('pa', 'heldNote', {}),
  resume_call: () => getDialerString('pa', 'resumedNote', {}),
  speaker_on: () => getDialerString('pa', 'speakerOnNote', {}),
  speaker_off: () => getDialerString('pa', 'speakerOffNote', {}),
  mute_call: () => getDialerString('pa', 'mutedNote', {}),
  unmute_call: () => getDialerString('pa', 'unmutedNote', {}),
  get_missed_calls: () => 'Samajh gaya: tuhadiyan missed calls.',
  add_contact: (s) => `Samajh gaya: contact add karo "${s.name}" (${s.phone}). Save karan ton pehlan main number dohra ke tasdeeq karanga.`,
  stop: () => 'Ruk gaya. Main dobara "Hey Ali" sun reha haan.',
  wait: () => 'Main intezar karanga — apna waqt lao. Main ab bhi sun reha haan, dobara "Hey Ali" kehan di lod nahi.',
  unknown: () => 'Main sun leya, par is ton koi hukm samajh nahi aaya. "Kamm banao …" ya "yaad dila …" aazmao.',
};

// Roman Hindi replies. (Devanagari reply text is a documented gap —
// see the stream report. A Devanagari reply falls back to this Roman
// table, never to an empty string.)
const HI: ReplyTemplateTable = {
  greeting: () => 'Namaste! Maine sun liya. Microphone dabayen aur batayen kya karna hai — jaise "kaam banao doodh lena".',
  create_task: (s) => `Samajh gaya: kaam banao "${s.title}". TXS / Tempo mein kaam banana abhi connected nahi hai, is liye maine yeh kahin save nahi kiya.`,
  create_reminder: (s) => `Samajh gaya: yaad dilao "${s.text}"${s.whenText ? ` — ${s.whenText}` : ''}. Reminders is build mein sirf locally save hote hain — TXS sync abhi connected nahi hai.`,
  set_alarm: (s) => `Alarm lag gaya${s.timeText ? ` — ${s.timeText} ke liye` : ''}. Muqarrar waqt par bajega — web par tab khula rakhain; app mein background mein bhi bajega.`,
  create_calendar_event: (s) => `Samajh gaya: calendar event "${s.title}". TXS / Tempo se calendar connection abhi live nahi hai.`,
  get_weather: (s) => `Samajh gaya: mausam${s.place ? ` — ${s.place} mein` : ''}. Live mausam ki jaankari abhi connected nahi hai — koi farzi bhavishyavani nahi.`,
  // §AL Stream 2: dollar price + open-app.
  get_dollar_price: () => 'Samajh gaya: dollar ki keemat — live USD se PKR rate check kar raha hoon.',
  open_app: (s) => `Samajh gaya: ${s.app ?? 'woh app'} khol raha hoon.`,
  get_fuel_price: (s) => `Samajh gaya: fuel ka rate${s.fuel ? ` — ${s.fuel}` : ''}. Live fuel ke rate abhi connected nahi hain — koi farzi rate nahi.`,
  start_focus: (s) => `TXS connected nahi hai, is liye maine is device par local focus timer shuru kar diya${s.minutes ? ` — ${s.minutes} minute ke liye` : ''}.`,
  get_daily_summary: () => 'Samajh gaya: aaj ka summary. TXS / Tempo ka summary abhi connected nahi hai.',
  get_txs_overview: () => 'Samajh gaya: TXS day. Aapki Tempo state TXS / Tempo connection se aati hai.',
  get_prayer_times: (s) => `Samajh gaya: namaz ka samay${s.place ? ` — ${s.place} mein` : ''}. Live namaz ka samay abhi connected nahi hai — koi farzi timetable nahi.`,
  get_time: (s) => (s.timeText ? `Samay ${s.timeText} hai.` : 'Main is device ki ghadi se samay bata sakta hoon.'),
  get_date: (s) => (s.dateText ? `Tarikh ${s.dateText} hai.` : 'Main is device ke calendar se tarikh bata sakta hoon.'),
  call_contact: (s) => `Samajh gaya: "${s.name}" ko call karo. Dial karne se pehle main number dohra kar pushti karoonga — pushti ke liye haan kahen, ya sampark pehle se maujood na ho to use Settings mein joden.`,
  whatsapp_1to1: (s) => `Samajh gaya: WhatsApp chat kholoonga${s.name ? ` — "${s.name}" ki` : s.phone ? ` — ${s.phone} ki` : ''}. Aap khud message bhejenge — main WhatsApp message kabhi nahi bhejta.`,
  youtube_search: (s) => `Samajh gaya: YouTube par "${s.query}" search karoonga. Main YouTube se asli results dikhaoonga — main YouTube video kabhi download nahi karta.`,
  whatsapp_message_digest: () => 'Samajh gaya: aaj WhatsApp par kis kis ka message aaya — sirf un messages se jo aap ke phone ne sync kiye hain, kuch farzi nahi.',
  whatsapp_message_lookup: (s) => `Samajh gaya: "${s.name}" ne WhatsApp par kya kaha — sirf un messages se jo aap ke phone ne sync kiye hain, kuch farzi nahi.`,
  scroll_feed: (s) => `Samajh gaya: screen wali app mein ek item ${s.direction === 'back' ? 'peeche' : 'aage'} scroll karta hoon — sirf is liye ke aap ne kaha.`,
  get_reel_count: () => 'Samajh gaya: aaj aap ne takreeban kitni reels dekhi hain.',
  answer_call: () => getDialerString('hi', 'answeredNote', {}),
  reject_call: () => getDialerString('hi', 'rejectedNote', {}),
  end_call: () => getDialerString('hi', 'endedNote', {}),
  who_is_calling: () => 'Samajh gaya: kaun call kar raha hai.',
  hold_call: () => getDialerString('hi', 'heldNote', {}),
  resume_call: () => getDialerString('hi', 'resumedNote', {}),
  speaker_on: () => getDialerString('hi', 'speakerOnNote', {}),
  speaker_off: () => getDialerString('hi', 'speakerOffNote', {}),
  mute_call: () => getDialerString('hi', 'mutedNote', {}),
  unmute_call: () => getDialerString('hi', 'unmutedNote', {}),
  get_missed_calls: () => 'Samajh gaya: aap ki missed calls.',
  add_contact: (s) => `Samajh gaya: contact add karo "${s.name}" (${s.phone}). Save karne se pehle main number dohra kar pushti karoonga.`,
  stop: () => 'Ruk gaya. Main dobara "Hey Ali" sun raha hoon.',
  wait: () => 'Main intezar karoonga — apna samay lein. Main ab bhi sun raha hoon, dobara "Hey Ali" kehne ki zaroorat nahi.',
  unknown: () => 'Maine sun liya, lekin is se koi hukm samajh nahi aaya. "Kaam banao …" ya "mujhe yaad dilao …" aazmayen.',
};

// Arabic script replies (RTL text; RTL layout is the styles stream's job).
const AR: ReplyTemplateTable = {
  greeting: () => 'السلام عليكم! سمعتك. اضغط على الميكروفون وأخبرني ماذا أفعل — مثلا "أنشئ مهمة شراء الحليب".',
  create_task: (s) => `فهمت: إنشاء مهمة "${s.title}". إنشاء المهام في TXS / Tempo غير متصل بعد، لذلك لم أحفظ هذا في أي مكان.`,
  create_reminder: (s) => `فهمت: تذكير "${s.text}"${s.whenText ? ` في ${s.whenText}` : ''}. التذكيرات محفوظة محليا فقط في هذا الإصدار — المزامنة مع TXS غير متصلة بعد.`,
  set_alarm: (s) => `تم ضبط المنبه${s.timeText ? ` — ${s.timeText}` : ''}. وسيرن في الوقت المحدد — أبقِ التبويب مفتوحا على الويب؛ وفي التطبيق سيرن في الخلفية أيضا.`,
  create_calendar_event: (s) => `فهمت: حدث تقويم "${s.title}". الاتصال بتقويم TXS / Tempo غير مباشر بعد.`,
  get_weather: (s) => `فهمت: الطقس${s.place ? ` في ${s.place}` : ''}. البحث المباشر عن الطقس غير متصل بعد — لا توقع مختلق.`,
  // §AL Stream 2: dollar price + open-app.
  get_dollar_price: () => 'فهمت: سعر الدولار — أتحقق من سعر الصرف المباشر للدولار الأمريكي مقابل الروبية الباكستانية.',
  open_app: (s) => `فهمت: أفتح ${s.app ?? 'ذلك التطبيق'}.`,
  get_fuel_price: (s) => `فهمت: سعر الوقود${s.fuel ? ` لـ ${s.fuel}` : ''}. أسعار الوقود المباشرة غير متصلة بعد — لا سعر مختلق.`,
  start_focus: (s) => `TXS غير متصل، لذلك بدأت مؤقت تركيز محلي على هذا الجهاز بدلا من ذلك${s.minutes ? ` لمدة ${s.minutes} دقيقة` : ''}.`,
  get_daily_summary: () => 'فهمت: الملخص اليومي. ملخص TXS / Tempo غير متصل بعد.',
  get_txs_overview: () => 'فهمت: يوم TXS. حالة Tempo الخاصة بك تأتي من اتصال TXS / Tempo.',
  get_prayer_times: (s) => `فهمت: أوقات الصلاة${s.place ? ` في ${s.place}` : ''}. أوقات الصلاة المباشرة غير متصلة بعد — لا جدول مختلق.`,
  get_time: (s) => (s.timeText ? `الساعة ${s.timeText}.` : 'أستطيع إخبارك بالوقت من ساعة هذا الجهاز.'),
  get_date: (s) => (s.dateText ? `التاريخ هو ${s.dateText}.` : 'أستطيع إخبارك بالتاريخ من تقويم هذا الجهاز.'),
  call_contact: (s) => `فهمت: اتصل بـ "${s.name}". سأعيد قراءة الرقم للتأكيد قبل الاتصال — قل نعم للتأكيد، أو أضف جهة الاتصال في الإعدادات أولا إن لم تكن موجودة.`,
  whatsapp_1to1: (s) => `فهمت: سأفتح محادثة واتساب${s.name ? ` لـ "${s.name}"` : s.phone ? ` لـ ${s.phone}` : ''}. سترسل الرسالة بنفسك — أنا لا أرسل رسائل واتساب أبدا.`,
  youtube_search: (s) => `فهمت: سأبحث في يوتيوب عن "${s.query}". سأعرض نتائج حقيقية من يوتيوب — أنا لا أحمل مقاطع يوتيوب أبدا.`,
  whatsapp_message_digest: () => 'فهمت: من راسلني على واتساب اليوم — فقط من الرسائل التي زامنها هاتفك، لا شيء مختلق.',
  whatsapp_message_lookup: (s) => `فهمت: ماذا قال "${s.name}" على واتساب — فقط من الرسائل التي زامنها هاتفك، لا شيء مختلق.`,
  scroll_feed: (s) => `فهمت: سأمرر عنصرا واحدا ${s.direction === 'back' ? 'إلى الخلف' : 'إلى الأمام'} في التطبيق الظاهر على الشاشة — فقط لأنك طلبت ذلك.`,
  get_reel_count: () => 'فهمت: كم مقطعا شاهدت اليوم تقريبا.',
  answer_call: () => getDialerString('ar', 'answeredNote', {}),
  reject_call: () => getDialerString('ar', 'rejectedNote', {}),
  end_call: () => getDialerString('ar', 'endedNote', {}),
  who_is_calling: () => 'فهمت: من يتصل.',
  hold_call: () => getDialerString('ar', 'heldNote', {}),
  resume_call: () => getDialerString('ar', 'resumedNote', {}),
  speaker_on: () => getDialerString('ar', 'speakerOnNote', {}),
  speaker_off: () => getDialerString('ar', 'speakerOffNote', {}),
  mute_call: () => getDialerString('ar', 'mutedNote', {}),
  unmute_call: () => getDialerString('ar', 'unmutedNote', {}),
  get_missed_calls: () => 'فهمت: مكالماتك الفائتة.',
  add_contact: (s) => `فهمت: إضافة جهة اتصال "${s.name}" (${s.phone}). سأعيد قراءة الرقم للتأكيد قبل الحفظ.`,
  stop: () => 'توقفت. أستمع إلى "Hey Ali" مجددا.',
  wait: () => 'سأنتظر — خذ وقتك. ما زلت أستمع، ولا حاجة لقول "Hey Ali" مجددا.',
  unknown: () => 'سمعتك، لكن لم أفهم أمرا من ذلك. جرب "أنشئ مهمة …" أو "ذكرني …" أو "كم الساعة".',
};

const IT: ReplyTemplateTable = {
  greeting: () => 'Ciao! Ti ho sentito. Tocca il microfono e dimmi cosa fare — per esempio "crea un compito comprare il latte".',
  create_task: (s) => `Capito: crea un compito "${s.title}". La creazione di compiti in TXS / Tempo non è ancora collegata, quindi non ho salvato nulla.`,
  create_reminder: (s) => `Capito: promemoria "${s.text}"${s.whenText ? ` alle ${s.whenText}` : ''}. I promemoria sono salvati solo localmente in questa versione — la sincronizzazione con TXS non è ancora collegata.`,
  set_alarm: (s) => `Sveglia impostata${s.timeText ? ` per ${s.timeText}` : ''}. Suonerà all'ora stabilita — sul web tieni aperta la scheda; nell'app suonerà anche in background.`,
  create_calendar_event: (s) => `Capito: evento di calendario "${s.title}". Il collegamento al calendario TXS / Tempo non è ancora attivo.`,
  get_weather: (s) => `Capito: meteo${s.place ? ` a ${s.place}` : ''}. La ricerca meteo in tempo reale non è ancora collegata — nessuna previsione inventata.`,
  // §AL Stream 2: dollar price + open-app.
  get_dollar_price: () => 'Capito: prezzo del dollaro — controllo il tasso di cambio USD-PKR in tempo reale.',
  open_app: (s) => `Capito: apro ${s.app ?? "quell'app"}.`,
  get_fuel_price: (s) => `Capito: prezzo del carburante${s.fuel ? ` per ${s.fuel}` : ''}. I prezzi del carburante in tempo reale non sono ancora collegati — nessun prezzo inventato.`,
  start_focus: (s) => `TXS non è collegato, quindi ho avviato un timer di concentrazione locale su questo dispositivo${s.minutes ? ` per ${s.minutes} minuti` : ''}.`,
  get_daily_summary: () => 'Capito: riepilogo giornaliero. Il riepilogo di TXS / Tempo non è ancora collegato.',
  get_txs_overview: () => 'Capito: giorno TXS. Il tuo stato Tempo arriva dalla connessione TXS / Tempo.',
  get_prayer_times: (s) => `Capito: orari di preghiera${s.place ? ` a ${s.place}` : ''}. Gli orari di preghiera in tempo reale non sono ancora collegati — nessun orario inventato.`,
  get_time: (s) => (s.timeText ? `Sono le ${s.timeText}.` : 'Posso dirti l’ora dall’orologio di questo dispositivo.'),
  get_date: (s) => (s.dateText ? `La data è ${s.dateText}.` : 'Posso dirti la data dal calendario di questo dispositivo.'),
  call_contact: (s) => `Capito: chiama "${s.name}". Ripeterò il numero per conferma prima di chiamare — di' sì per confermare, oppure aggiungi il contatto nelle Impostazioni se non ce l'ho ancora.`,
  whatsapp_1to1: (s) => `Capito: apro la chat WhatsApp${s.name ? ` di “${s.name}”` : s.phone ? ` di ${s.phone}` : ''}. Invierai tu il messaggio — io non invio mai messaggi WhatsApp.`,
  youtube_search: (s) => `Capito: cerco "${s.query}" su YouTube. Mostrerò risultati reali da YouTube — non scarico mai video di YouTube.`,
  whatsapp_message_digest: () => 'Capito: chi mi ha scritto su WhatsApp oggi — solo dai messaggi sincronizzati dal tuo telefono, niente di inventato.',
  whatsapp_message_lookup: (s) => `Capito: cosa ha detto "${s.name}" su WhatsApp — solo dai messaggi sincronizzati dal tuo telefono, niente di inventato.`,
  scroll_feed: (s) => `Capito: scorri di un elemento ${s.direction === 'back' ? 'indietro' : 'avanti'} nell'app sullo schermo — solo perché l'hai chiesto.`,
  get_reel_count: () => 'Capito: quanti reel hai guardato oggi (conteggio approssimativo).',
  answer_call: () => getDialerString('it', 'answeredNote', {}),
  reject_call: () => getDialerString('it', 'rejectedNote', {}),
  end_call: () => getDialerString('it', 'endedNote', {}),
  who_is_calling: () => 'Capito: chi sta chiamando.',
  hold_call: () => getDialerString('it', 'heldNote', {}),
  resume_call: () => getDialerString('it', 'resumedNote', {}),
  speaker_on: () => getDialerString('it', 'speakerOnNote', {}),
  speaker_off: () => getDialerString('it', 'speakerOffNote', {}),
  mute_call: () => getDialerString('it', 'mutedNote', {}),
  unmute_call: () => getDialerString('it', 'unmutedNote', {}),
  get_missed_calls: () => 'Capito: le tue chiamate perse.',
  add_contact: (s) => `Capito: aggiungi il contatto "${s.name}" (${s.phone}). Ripeterò il numero per conferma prima di salvarlo.`,
  stop: () => 'Mi fermo. Ascolto di nuovo "Hey Ali".',
  wait: () => 'Aspetto — prenditi pure il tempo. Sto ancora ascoltando, non serve dire di nuovo "Hey Ali".',
  unknown: () => 'Ti ho sentito, ma non ho capito il comando. Prova "crea un compito …", "ricordami di …" o "che tempo fa".',
};

export const REPLY_TEMPLATES: Record<LanguageId, ReplyTemplateTable> = {
  en: EN,
  ur: UR,
  pa: PA,
  hi: HI,
  ar: AR,
  it: IT,
};

/** Roman-Urdu variant table for 'ur' (used when the input was Roman Urdu). */
export const REPLY_TEMPLATES_UR_ROMAN: ReplyTemplateTable = UR_ROMAN;

/** True when a template exists for this language + kind. Every kind
 *  exists in every table in this build, so this is a guard for future
 *  tables, not a branch the app hits today. */
export function hasReplyTemplate(language: LanguageId, kind: ReplyKind): boolean {
  const table = REPLY_TEMPLATES[language];
  return Boolean(table && typeof table[kind] === 'function');
}

/** Resolve which table to use: 'ur' + variant 'roman' uses the Roman
 *  table; PA/HI/AR/IT/EN ignore the variant (their tables are single-
 *  script in this build — PA/HI Roman, AR script, IT/EN Latin). */
function tableFor(language: LanguageId, variant: ReplyVariant): ReplyTemplateTable {
  if (language === 'ur' && variant === 'roman') return UR_ROMAN;
  return REPLY_TEMPLATES[language];
}

/** §AG tools: the 16 local-list kinds (no `tool_` prefix). */
const S6_TOOL_KINDS = new Set([
  'list_todos', 'complete_todo', 'clear_todos',
  'add_shopping_item', 'list_shopping', 'check_shopping_item',
  'add_income', 'list_income', 'add_habit', 'complete_habit', 'list_habits',
  'list_reminders', 'complete_reminder', 'list_calendar',
  'get_population', 'decide',
]);

/** Generic acknowledgement labels for tool kinds whose stream strings
 *  carry result slots the parser cannot fill (S4 voice kinds, S6 list
 *  kinds). Never invents a value — the action's own message (turn.ts
 *  speaks it) carries the real result. */
const TOOL_ACK_LABELS: Record<string, { en: string; ur: string; roman: string }> = {
  tool_password_generate: { en: 'generating a password on this device', ur: 'اس ڈیوائس پر پاس ورڈ بنا رہا ہوں', roman: 'is device par password bana raha hoon' },
  tool_random_number: { en: 'picking a random number', ur: 'بے ترتیب نمبر چن رہا ہوں', roman: 'be-tarteeb number chun raha hoon' },
  tool_random_pick: { en: 'picking one of your options', ur: 'آپ کے اختیارات میں سے ایک چن رہا ہوں', roman: 'aap ke ikhtiyarat mein se aik chun raha hoon' },
  tool_battery_level: { en: 'checking the battery level', ur: 'بیٹری لیول چیک کر رہا ہوں', roman: 'battery level check kar raha hoon' },
  tool_vibrate: { en: 'vibrating now', ur: 'اب وائبریٹ ہو رہا ہے', roman: 'ab vibrate ho raha hai' },
  tool_device_info: { en: 'showing your device info', ur: 'آپ کے ڈیوائس کی معلومات دکھا رہا ہوں', roman: 'aap ke device ki maloomat dikha raha hoon' },
  list_todos: { en: 'showing your to-do list', ur: 'آپ کی کرنے والی فہرست دکھا رہا ہوں', roman: 'aap ki karne wali fehrist dikha raha hoon' },
  complete_todo: { en: 'ticking off that to-do', ur: 'وہ کام مکمل کر رہا ہوں', roman: 'woh kaam mukammal kar raha hoon' },
  clear_todos: { en: 'clearing your completed to-dos', ur: 'آپ کے مکمل کام صاف کر رہا ہوں', roman: 'aap ke mukammal kaam saaf kar raha hoon' },
  add_shopping_item: { en: 'adding that to your shopping list', ur: 'وہ آپ کی خریداری کی فہرست میں شامل کر رہا ہوں', roman: 'woh aap ki khareedari ki fehrist mein shaamil kar raha hoon' },
  list_shopping: { en: 'showing your shopping list', ur: 'آپ کی خریداری کی فہرست دکھا رہا ہوں', roman: 'aap ki khareedari ki fehrist dikha raha hoon' },
  check_shopping_item: { en: 'checking that off your shopping list', ur: 'وہ آپ کی خریداری کی فہرست سے چیک کر رہا ہوں', roman: 'woh aap ki khareedari ki fehrist se check kar raha hoon' },
  add_income: { en: 'recording that income', ur: 'وہ آمدنی ریکارڈ کر رہا ہوں', roman: 'woh aamdani record kar raha hoon' },
  list_income: { en: 'showing your income', ur: 'آپ کی آمدنی دکھا رہا ہوں', roman: 'aap ki aamdani dikha raha hoon' },
  add_habit: { en: 'adding that habit', ur: 'وہ عادت شامل کر رہا ہوں', roman: 'woh aadat shaamil kar raha hoon' },
  complete_habit: { en: 'marking that habit done for today', ur: 'آج کے لیے وہ عادت مکمل کر رہا ہوں', roman: 'aaj ke liye woh aadat mukammal kar raha hoon' },
  list_habits: { en: 'showing your habits', ur: 'آپ کی عادتیں دکھا رہا ہوں', roman: 'aap ki aadatein dikha raha hoon' },
  list_reminders: { en: 'showing your reminders', ur: 'آپ کی یاد دہانیاں دکھا رہا ہوں', roman: 'aap ki yaad-dahaniyan dikha raha hoon' },
  complete_reminder: { en: 'marking that reminder done', ur: 'وہ یاد دہانی مکمل کر رہا ہوں', roman: 'woh yaad-dahani mukammal kar raha hoon' },
  list_calendar: { en: 'showing your calendar', ur: 'آپ کا کیلنڈر دکھا رہا ہوں', roman: 'aap ka calendar dikha raha hoon' },
  get_population: { en: 'checking the world population estimate', ur: 'دنیا کی آبادی کا تخمینہ چیک کر رہا ہوں', roman: 'duniya ki aabadi ka takhmeena check kar raha hoon' },
  decide: { en: 'picking one of your options', ur: 'آپ کے اختیارات میں سے ایک چن رہا ہوں', roman: 'aap ke ikhtiyarat mein se aik chun raha hoon' },
  list_alarms: { en: 'listing your alarms', ur: 'آپ کے الارم دکھا رہا ہوں', roman: 'aap ke alarm dikha raha hoon' },
  cancel_alarm: { en: 'cancelling that alarm', ur: 'وہ الارم منسوخ کر رہا ہوں', roman: 'woh alarm mansookh kar raha hoon' },
};

/** §AG tool reply text (EN + Urdu script + Roman Urdu). Sources, in
 *  order: S2/S5 static strings, S3 `need` prompt, S4 `open_tool`
 *  (filled with the tool name), S4 flashlight on/off, then the generic
 *  ack labels above. PA/HI/AR/IT get the EN text (fallback, never
 *  empty). Returns null for non-tool kinds. */
function toolReplyText(cmd: ReplyCommand, language: LanguageId, variant: ReplyVariant): string | null {
  const kind = cmd.kind;
  if (!kind.startsWith('tool_') && kind !== 'open_tool' && !S6_TOOL_KINDS.has(kind)
    && kind !== 'list_alarms' && kind !== 'cancel_alarm') return null;
  const lang3 = language === 'ur' ? (variant === 'roman' ? 'roman' : 'ur') : 'en';
  const s2 = TOOLS_S2_STRINGS[kind];
  if (s2) return s2[lang3];
  const s5 = TOOLS_S5_STRINGS[kind];
  if (s5) return s5[lang3];
  const s3need = (TOOLS_S3_STRINGS as Record<string, { need?: Record<string, string> }>)[kind]?.need;
  if (s3need) return s3need[lang3] ?? s3need.en;
  if (kind === 'open_tool') {
    const tool = ('tool' in cmd && typeof cmd.tool === 'string') ? cmd.tool : 'tool';
    return fillToolReply(TOOLS_S4_STRINGS.open_tool[lang3], { tool });
  }
  if (kind === 'tool_flashlight') {
    const on = 'on' in cmd ? cmd.on === true : true;
    if (lang3 === 'ur') return on ? 'ٹارچ آن کر رہا ہوں۔' : 'ٹارچ بند کر رہا ہوں۔';
    if (lang3 === 'roman') return on ? 'Torch on kar raha hoon.' : 'Torch band kar raha hoon.';
    return on ? 'Turning the flashlight on.' : 'Turning the flashlight off.';
  }
  const label = TOOL_ACK_LABELS[kind];
  if (label) {
    if (lang3 === 'ur') return `سمجھ گیا: ${label.ur}۔`;
    if (lang3 === 'roman') return `Samajh gaya: ${label.roman}.`;
    return `Understood: ${label.en}.`;
  }
  return null;
}

/** Reply text for a parsed command in a language. Never throws, never
 *  returns an empty string: a missing table/kind falls back to EN, and
 *  a missing kind falls back to the EN `unknown` template. Use
 *  `getReply()` when the caller needs to know a fallback happened. */
export function describeReply(
  cmd: ReplyCommand,
  language: LanguageId = 'en',
  opts?: { variant?: ReplyVariant },
): string {
  const variant = opts?.variant ?? 'script';
  const table = tableFor(language, variant);
  const fn = table?.[cmd.kind] ?? EN[cmd.kind];
  if (fn) {
    const text = fn(slotsOf(cmd));
    if (text && text.trim().length > 0) return text;
  }
  const tool = toolReplyText(cmd, language, variant);
  if (tool && tool.trim().length > 0) return tool;
  const unknown = EN.unknown;
  return unknown ? unknown(slotsOf(cmd)) : 'I heard you, but I could not work out a command from that.';
}

export interface ReplyResult {
  /** The reply text (never empty). */
  text: string;
  /** The language the text is actually in. */
  language: LanguageId;
  /** True when the requested language had no template and EN was used. */
  fellBackToEnglish: boolean;
  /** The one-time fallback note, or null (already shown, or no fallback). */
  note: string | null;
}

/** Reply + fallback reporting for the response-language policy. Pass
 *  `fallbackNoteShown` from the conversation state: the note is returned
 *  at most once per conversation. */
export function getReply(
  cmd: ReplyCommand,
  language: LanguageId,
  opts?: { variant?: ReplyVariant; fallbackNoteShown?: boolean },
): ReplyResult {
  const variant = opts?.variant ?? 'script';
  const table = tableFor(language, variant);
  const fn = table ? table[cmd.kind] : undefined;
  if (fn) {
    return {
      text: fn(slotsOf(cmd)),
      language,
      fellBackToEnglish: false,
      note: null,
    };
  }
  // §AG tools: EN + Urdu script + Roman Urdu from the stream modules;
  // PA/HI/AR/IT fall back to the EN text (fellBackToEnglish: true).
  const toolText = toolReplyText(cmd, language, variant);
  if (toolText) {
    const usedEnglish = language !== 'en' && language !== 'ur';
    return {
      text: toolText,
      language: usedEnglish ? 'en' : language,
      fellBackToEnglish: usedEnglish,
      note: usedEnglish && !opts?.fallbackNoteShown ? fallbackNotice(language, 'en', { variant }) : null,
    };
  }
  const enFn = EN[cmd.kind] ?? EN.unknown;
  return {
    text: enFn ? enFn(slotsOf(cmd)) : 'I heard you, but I could not work out a command from that.',
    language: 'en',
    fellBackToEnglish: true,
    note: opts?.fallbackNoteShown ? null : fallbackNotice(language, 'en', { variant }),
  };
}

/** The one-time note, spoken/written in the FALLBACK language, when a
 *  reply falls back from `detected` to `fallback`. Returns null when
 *  both are the same language (no fallback happened). */
export function fallbackNotice(
  detected: LanguageId,
  fallback: LanguageId,
  opts?: { variant?: ReplyVariant },
): string | null {
  if (detected === fallback) return null;
  const name = LANGUAGE_REGISTRY[detected].displayName;
  const variant = opts?.variant ?? 'script';
  switch (fallback) {
    case 'en':
      return `I can understand ${name}, but I’ll reply in English for now.`;
    case 'ur':
      return variant === 'roman'
        ? `Main ${name} samajh sakta hoon, lekin filhal main Urdu mein jawab doon ga.`
        : `میں ${name} سمجھ سکتا ہوں، لیکن فی الحال میں اردو میں جواب دوں گا۔`;
    case 'pa':
      return `Main ${name} samajh sakda haan, par filhal main Punjabi vich jawab devanga.`;
    case 'hi':
      return `Main ${name} samajh sakta hoon, lekin filhal main Hindi mein jawab doonga.`;
    case 'ar':
      return `أستطيع فهم ${name}، لكنني سأرد بالعربية الآن.`;
    case 'it':
      return `Capisco ${name}, ma per ora risponderò in italiano.`;
  }
}

/* ------------------------------------------------------------------ */
/* Dictated-number dial flow (§Z, 19 Nov 2026).                       */
/*                                                                      */
/* The flow's spoken replies, one table per language (EN, UR script,  */
/* UR Roman, PA, HI, AR, IT — the same 7 tables as the rest of this    */
/* module). The read-back IS the confirmation: there is no separate    */
/* screen or button, so the read-back names the number (and the saved  */
/* contact, when the number matches one) and asks for the yes. The     */
/* owner is addressed BY NAME from the owner-name memory               */
/* (turn.ts passes ctx.ownerName — the signup `users.name`); with no   */
/* name stored the greeting is plain — a name is never invented.       */
/* ------------------------------------------------------------------ */

type DialTable = Record<LanguageId, { script: string; roman?: string }>;

function dialPick(
  table: DialTable,
  language: LanguageId,
  variant: ReplyVariant,
  ownerName?: string | null,
): string {
  const entry = table[language] ?? table.en;
  const text = variant === 'roman' && entry.roman ? entry.roman : entry.script;
  const addr = addressPrefix(ownerName, language, variant);
  return addr ? `${addr}${text}` : text;
}

/** "Ji {name}, number likhwayen aap" — the ask after "dial karo". */
const DIAL_ASK: DialTable = {
  en: { script: 'please tell me the number — I will put it on the dial pad.' },
  ur: { script: 'نمبر لکھوائیں آپ۔', roman: 'number likhwayen aap.' },
  pa: { script: 'number likhwayo tusi — main dial pad te likh davanga.' },
  hi: { script: 'number likhwayen aap — main dial pad par likh doon ga.' },
  ar: { script: 'من فضلك أملِ الرقم — سأضعه على لوحة الاتصال.' },
  it: { script: 'dimmi il numero, per favore — lo metto sul tastierino.' },
};

export function dialAskNumberReply(
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
  ownerName?: string | null,
): string {
  return dialPick(DIAL_ASK, language, variant, ownerName);
}

/** The read-back: "sun lein, aap ne ye likhwaya: 0312…" (+ the saved
 *  contact's name when the number matches one). Saying yes to this IS
 *  the confirmation — no separate screen or button. */
export function dialReadbackReply(
  digits: string,
  contactName: string | null,
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
  ownerName?: string | null,
): string {
  const addr = addressPrefix(ownerName, language, variant);
  switch (language) {
    case 'ur':
      if (variant === 'roman') {
        return `${addr}Sun lein, aap ne ye likhwaya: ${digits}.${contactName ? ` Ye number ${contactName} ka hai.` : ''} Haan kahen — "haan, done, yahi hai" — to main dial kar doon ga.`;
      }
      return `${addr}سن لیں، آپ نے یہ لکھوایا: ${digits}۔${contactName ? ` یہ نمبر ${contactName} کا ہے۔` : ''} ہاں کہیں تو میں ڈائل کر دوں گا۔`;
    case 'pa':
      return `${addr}Sun lao, tusi ye likhwaya: ${digits}.${contactName ? ` Ye number ${contactName} da hai.` : ''} Haan kaho te main dial kar davanga.`;
    case 'hi':
      return `${addr}Sun lein, aap ne ye likhwaya: ${digits}.${contactName ? ` Ye number ${contactName} ka hai.` : ''} Haan kahen to main dial kar doon ga.`;
    case 'ar':
      return `${addr}اسمع — هذا ما أملَيتَه: ${digits}.${contactName ? ` هذا الرقم يخص ${contactName}.` : ''} قل نعم وسأتصل به.`;
    case 'it':
      return `${addr}Ascolta — hai dettato: ${digits}.${contactName ? ` Questo numero è di ${contactName}.` : ''} Di' sì e chiamo.`;
    default:
      return `${addr}Listen — you dictated: ${digits}.${contactName ? ` This number belongs to ${contactName}.` : ''} Say yes — "haan, done, yahi hai" — and I will dial it.`;
  }
}

/** A grouped dictation ("zero three hundred") — ambiguous, never
 *  guessed: ask for digit-by-digit dictation instead. */
const DIAL_AMBIGUOUS: DialTable = {
  en: { script: 'That sounded like a grouped number — like "three hundred" — which can mean more than one number. Please say it again, digit by digit.' },
  ur: { script: 'یہ گروپ والا نمبر لگا — جیسے "تین سو" — اس کے ایک سے زیادہ مطلب ہو سکتے ہیں۔ نمبر دوبارہ بول دیں، ایک ایک ہندسہ۔', roman: 'Ye grouped number jaisa laga — jaise "three hundred" — is ke ek se zyada matlab ho sakte hain. Number dobara bol dein, aik aik digit.' },
  pa: { script: 'Ye grouped number jeya lageya — jeevan "three hundred" — is de ik ton zyada matlab ho sakde ne. Number dobara bolo, ik ik digit.' },
  hi: { script: 'Ye grouped number jaisa laga — jaise "three hundred" — is ke ek se zyada matlab ho sakte hain. Number dobara bol dein, ek ek digit.' },
  ar: { script: 'بدا ذلك رقما مجمّعا — مثل "ثلاثمئة" — وقد يعني أكثر من رقم واحد. من فضلك قل الرقم مجددا، رقما رقما.' },
  it: { script: 'Sembrava un numero raggruppato — come "trecento" — che può significare più di un numero. Per favore ridillo, cifra per cifra.' },
};

export function dialAmbiguousReply(
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
  ownerName?: string | null,
): string {
  return dialPick(DIAL_AMBIGUOUS, language, variant, ownerName);
}

/** Too few / too many / no digits heard — ask again, never dial. */
const DIAL_INVALID: DialTable = {
  en: { script: 'I could not hear a complete number — please say the full number again, digit by digit.' },
  ur: { script: 'مکمل نمبر سنائی نہیں دیا — پورا نمبر دوبارہ بول دیں، ایک ایک ہندسہ۔', roman: 'Poora number sunai nahi diya — poora number dobara bol dein, aik aik digit.' },
  pa: { script: 'Poora number sunai nahi ditta — poora number dobara bolo, ik ik digit.' },
  hi: { script: 'Poora number sunai nahi diya — poora number dobara bol dein, ek ek digit.' },
  ar: { script: 'لم أسمع رقما كاملا — من فضلك قل الرقم الكامل مجددا، رقما رقما.' },
  it: { script: 'Non ho sentito un numero completo — per favore ridì il numero intero, cifra per cifra.' },
};

export function dialInvalidReply(
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
  ownerName?: string | null,
): string {
  return dialPick(DIAL_INVALID, language, variant, ownerName);
}

/** "Ab ise call karo" with nothing noted in this session. */
const DIAL_NO_NOTED: DialTable = {
  en: { script: 'No number is noted right now — please say the number first, and I will read it back before dialling.' },
  ur: { script: 'ابھی کوئی نمبر نوٹ نہیں ہے — پہلے نمبر بول دیں، پھر میں دہرا کر تصدیق کر کے ڈائل کروں گا۔', roman: 'Abhi koi number note nahi hai — pehle number bol dein, phir main dohra kar tasdeeq kar ke dial karoon ga.' },
  pa: { script: 'Hun koi number note nahi hai — pehlan number bolo, phir main dohra ke tasdeeq kar ke dial karanga.' },
  hi: { script: 'Abhi koi number note nahi hai — pehle number bol dein, phir main dohra kar pushti kar ke dial karoon ga.' },
  ar: { script: 'لا يوجد رقم مسجّل الآن — من فضلك قل الرقم أولا، وسأعيده عليك للتأكيد قبل الاتصال.' },
  it: { script: 'Nessun numero annotato al momento — dimmi prima il numero, e lo ripeterò per conferma prima di chiamare.' },
};

export function dialNoNotedReply(
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
  ownerName?: string | null,
): string {
  return dialPick(DIAL_NO_NOTED, language, variant, ownerName);
}

/** A channel was named after the read-back ("WhatsApp se") — a
 *  dictated number is dialled on the dial pad only; the note keeps
 *  the noted number and asks for the yes again. */
const DIAL_CHANNEL_NOTE: DialTable = {
  en: { script: 'A dictated number is dialled on the dial pad only — say yes and I will dial it.' },
  ur: { script: 'لکھوایا گیا نمبر صرف ڈائل پیڈ سے ڈائل ہوتا ہے — ہاں کہیں تو میں ڈائل کر دوں گا۔', roman: 'Likhwaya gaya number sirf dial pad se dial hota hai — haan kahen to main dial kar doon ga.' },
  pa: { script: 'Likhwaya gaya number sirf dial pad ton dial hunda hai — haan kaho te main dial kar davanga.' },
  hi: { script: 'Likhwaya gaya number sirf dial pad se dial hota hai — haan kahen to main dial kar doon ga.' },
  ar: { script: 'الرقم المُملَى يُتصل به عبر لوحة الاتصال فقط — قل نعم وسأتصل به.' },
  it: { script: 'Un numero dettato si chiama solo con il tastierino — di\' sì e chiamo.' },
};

export function dialChannelNoteReply(
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
): string {
  return dialPick(DIAL_CHANNEL_NOTE, language, variant, null);
}

/** "Galat hai" / "wrong number" after the read-back — re-take the
 *  number, never dial the one just read back. */
const DIAL_WRONG: DialTable = {
  en: { script: 'OK — no problem. Please say the number again, digit by digit.' },
  ur: { script: 'ٹھیک ہے — کوئی بات نہیں۔ نمبر دوبارہ بول دیں، ایک ایک ہندسہ۔', roman: 'Theek hai — koi baat nahi. Number dobara bol dein, aik aik digit.' },
  pa: { script: 'Theek hai — koi gall nahi. Number dobara bolo, ik ik digit.' },
  hi: { script: 'Theek hai — koi baat nahi. Number dobara bol dein, ek ek digit.' },
  ar: { script: 'حسنا — لا مشكلة. من فضلك قل الرقم مجددا، رقما رقما.' },
  it: { script: 'Va bene — nessun problema. Per favore ridì il numero, cifra per cifra.' },
};

export function dialWrongNumberReply(
  language: LanguageId = 'en',
  variant: ReplyVariant = 'script',
  ownerName?: string | null,
): string {
  return dialPick(DIAL_WRONG, language, variant, ownerName);
}
