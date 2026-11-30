// @ts-nocheck
/** Local TypeScript command parser — no network, no AI service, no paid API.
 *  Parses English + Roman Urdu + Urdu-script + Punjabi + Hindi + Arabic +
 *  Italian commands into typed intents (ULTIMATE MASTER §6.4, Stream S4/S8).
 *  Anything it cannot parse returns { kind: 'unknown' } — never a guessed action.
 *
 *  How parsing works (in order):
 *  1. The pre-existing EN + Roman-Urdu + Urdu-script base (the 9 TXS
 *     intents + greeting) runs first, unchanged in behaviour — it keeps
 *     its slot-splitting (calendar/reminder `whenText`) and its exact
 *     existing outputs.
 *  2. S6's pattern tables (`language-patterns.ts`, imported — never
 *     edited here) run next, in detected-language order. They supply the
 *     NEW intents (time/date, stop, call/add-contact), the Urdu-script
 *     gaps the probe found (alarm, calendar, focus, daily summary) and
 *     the PA / HI / AR / IT packs.
 *  3. A wait-phrase exact match, then a stop-phrase exact match
 *     (Decisions Q7 lists, via S6's `STOP_PHRASES` / Stream 6's
 *     `WAIT_PHRASES` — wait is checked first: pausing is not stopping).
 *  4. Correction (Stream 3 completion round): "no, in Karachi"
 *     strips the marker and re-runs the remainder through steps
 *     1–3 + 5 once, so the last intent re-runs with the corrected
 *     slot. A bare "no" never reaches here (step 3 returns `stop`).
 *  5. Follow-up resolution against the conversation context (when one is
 *     passed): slot carry-over ONLY when the new utterance has no
 *     explicit slot; the parser NEVER invents a slot. Bare date words
 *     ("aur parso?") resolve here when the last intent carries a date.
 *  6. Focus number-word fallback ("start focus for twenty five minutes").
 *
 *  THE PROBE BUG, FIXED: the old greeting regex ended each Urdu-script
 *  token with `\b`, which can never match after an Arabic letter, so
 *  سلام / السلام علیکم alone returned `unknown`. Script tokens now end
 *  with S6's script-aware `SCRIPT_END` lookahead, never `\b`.
 *
 *  LIMITATIONS (documented, not hidden):
 *  - Number words ARE handled for focus minutes ("twenty five minutes"
 *    → 25; EN 1–99, UR/HI/PA/IT/AR 1–30, plus non-Latin digits folded
 *    to ASCII — Stream 3 completion round). They are NOT handled
 *    anywhere else: times stay as raw text (`timeText` / `whenText`)
 *    and are passed through unparsed, so "set alarm for six" keeps
 *    timeText "six" and "remind me ... in twenty five minutes" keeps
 *    the words in the reminder text.
 *  - Corrections ("no, in Karachi") re-run the last intent with the
 *    corrected slot; a bare date word ("aur parso?") resolves against
 *    the last intent ONLY when that intent carries a date
 *    (calendar / reminder / get_date). After weather / fuel / prayer
 *    there is no date slot, so a bare date word stays `unknown`
 *    (never guessed) — see MULTILINGUAL-STATUS.md.
 *  - `kal` is read as TOMORROW in follow-up context (calendar /
 *    reminder follow-ups are future-oriented); the yesterday reading
 *    of kal is not resolved. `parso` = day after tomorrow (+2).
 *  - The get_date ACTION recomputes today from the device clock and
 *    ignores the parser's `dateText` — a parser-level offset date
 *    (e.g. parso → 17 Nov 2026) is correct in the parsed command but
 *    the spoken turn still says today until the action honours the
 *    slot (flagged in MULTILINGUAL-STATUS.md, not this stream's files).
 *  - `stripWakePhrase`'s bare-`ali` fallback (C-48, kept with a note):
 *    a command genuinely starting with the word "Ali" loses its first
 *    word. It exists because STT often hears "Hey Ali" as "Ali".
 *  - Arabic-script spelling is normalised for MATCHING ONLY
 *    (`normalizeScriptText`): slots are extracted from the normalised
 *    text, so an Arabic ي/ك in a title is folded to the Urdu ی/ک form.
 *    Displayed text should come from the raw transcript, not the slot.
 */

import { resolveOpenApp, type OpenAppCatalogEntry } from '../ondevice-answers/open-app';
import { matchRegionalOrMixed } from '../voice/regional-packs';
import { DEFAULT_WAKE_PHRASE } from '../settings/admin-settings';
import { parseDialledDigits } from '../dial/digits';
import {
  STOP_PHRASES,
  WAIT_PHRASES,
  SCRIPT_END,
  matchIntent,
  matchNavigationCommand,
  normalizeScriptText,
  type PatternMatch,
} from './language-patterns';
import { describeReply, dialAskNumberReply, dialReadbackReply } from './replies';
import { LANGUAGE_IDS, type LanguageId } from '../language/registry';
import { detectLatinLanguage, detectScript } from '../language/detect';
import { formatDeviceDate, formatDeviceTime } from '../actions/device-clock';
import type { ConversationContext } from '../conversation/context';
import { parseScrollIntent } from '../scroll/scroll-intent';
import { parseDialerIntent } from '../../dialer/dialer-intent';
import { TOOLS_S2_INTENTS } from '../actions/tools-s2-intents';
import { matchToolIntent, type ToolS3Kind } from '../actions/tools-s3-intents';
import { TOOLS_S4_INTENTS } from '../actions/tools-s4-intents';
import { TOOLS_S5_INTENTS } from '../actions/tools-s5-intents';
import { TOOLS_S6_INTENTS } from '../actions/tools-s6-intents';

/** §AG Stream 2 kinds (#1–18, time + travel). */
export type ToolS2Kind =
  | 'tool_stopwatch_start' | 'tool_stopwatch_stop' | 'tool_stopwatch_lap' | 'tool_stopwatch_reset'
  | 'tool_countdown_start' | 'tool_countdown_cancel'
  | 'tool_world_clock' | 'tool_focus_start' | 'tool_focus_stop'
  | 'tool_date_diff' | 'tool_age_calc' | 'tool_tz_convert'
  | 'tool_speed' | 'tool_running_start' | 'tool_running_stop' | 'tool_distance'
  | 'tool_compass' | 'tool_altimeter' | 'tool_coordinates'
  | 'tool_trip_start' | 'tool_trip_stop' | 'tool_trip_status'
  | 'tool_fuel_efficiency' | 'tool_steps'
  | 'tool_route_start' | 'tool_route_stop' | 'tool_route_save' | 'tool_route_distance';

/** §AG Stream 5 kinds (#71–90, image/video/file + internet/network). */
export type ToolS5Kind =
  | 'tool_image_resizer' | 'tool_image_cropper' | 'tool_image_to_pdf'
  | 'tool_pdf_to_images' | 'tool_pdf_merger' | 'tool_pdf_splitter' | 'tool_pdf_compressor'
  | 'tool_ocr' | 'tool_video_to_mp3' | 'tool_video_trimmer'
  | 'tool_ip_checker' | 'tool_dns_lookup' | 'tool_domain_checker' | 'tool_website_status'
  | 'tool_ping_test' | 'tool_wifi_signal' | 'tool_port_checker' | 'tool_http_headers'
  | 'tool_link_checker' | 'tool_qr_wifi';

export type ParsedCommand =
  | { kind: 'create_task'; title: string }
  | { kind: 'create_reminder'; text: string; whenText: string | null }
  | { kind: 'set_alarm'; timeText: string }
  | { kind: 'create_calendar_event'; title: string; whenText: string | null }
  | { kind: 'get_weather'; place: string | null }
  | { kind: 'get_dollar_price' }
  | { kind: 'get_silver_price' }
  | { kind: 'get_brent_price' }
  | { kind: 'get_qibla_direction'; place: string | null }
  | { kind: 'open_app'; entry: OpenAppCatalogEntry; query?: string | null }
  | { kind: 'get_fuel_price'; fuel: 'petrol' | 'diesel' | null }
  | { kind: 'youtube_search'; query: string }
  | { kind: 'start_focus'; minutes: number | null }
  | { kind: 'get_daily_summary' }
  | { kind: 'get_txs_overview' }
  | { kind: 'get_prayer_times'; place: string | null }
  | { kind: 'get_time'; timeText?: string }
  | { kind: 'get_date'; dateText?: string }
  | { kind: 'stop' }
  | { kind: 'wait' }
  | { kind: 'call_contact'; name: string }
  | { kind: 'add_contact'; name: string; phone: string }
  | { kind: 'dial_number'; digits: string | null; refersToNoted?: boolean }
  | { kind: 'whatsapp_1to1'; waKind: 'text' | 'voice'; name: string | null; phone: string | null; text: string | null }
  | { kind: 'whatsapp_message_digest' }
  | { kind: 'whatsapp_message_lookup'; name: string }
  | { kind: 'scroll_feed'; direction: 'forward' | 'back' }
  | { kind: 'get_reel_count' }
  | { kind: 'answer_call' }
  | { kind: 'reject_call' }
  | { kind: 'end_call' }
  | { kind: 'who_is_calling' }
  | { kind: 'hold_call' }
  | { kind: 'resume_call' }
  | { kind: 'speaker_on' }
  | { kind: 'speaker_off' }
  | { kind: 'mute_call' }
  | { kind: 'unmute_call' }
  | { kind: 'get_missed_calls' }
  | { kind: 'greeting' }
  /* §AG 100 tools (20 Nov 2026). Slot bags — the actions read slots
   * defensively (missing slot → `invalid` with guidance, never a
   * guess), so a kind with null slots is still a real parse. */
  | { kind: ToolS2Kind; city?: string | null; durationText?: string | null; minutes?: number | null; fromDate?: string | null; toDate?: string | null; birthDate?: string | null; asOfDate?: string | null; timeText?: string | null; fromZone?: string | null; toZone?: string | null; distanceKm?: number | null; fuelLitres?: number | null; label?: string | null; from?: string | null; to?: string | null }
  | { kind: ToolS3Kind; weightKg?: number | null; heightCm?: number | null; ageYears?: number | null; sex?: 'male' | 'female' | null; activity?: string | null; action?: string | null; ml?: number | null; bpm?: number | null; exercise?: string | null; sets?: number | null; repsPerSet?: number | null; restSeconds?: number | null; reps?: number | null; hours?: number | null; distanceKm?: number | null; minutes?: number | null; seconds?: number | null; part?: string | null; valueCm?: number | null; expression?: string | null; principal?: number | null; annualRate?: number | null; months?: number | null; mode?: string | null; years?: number | null; costPrice?: number | null; sellingPrice?: number | null; amount?: number | null; ratePct?: number | null; income?: number | null; year?: number | null; total?: number | null; people?: number | null; tipPct?: number | null; price?: number | null; quantity?: number | null; discountPct?: number | null; a?: number | null; b?: number | null; value?: number | null; from?: string | null; to?: string | null }
  | { kind: 'open_tool'; tool: string }
  | { kind: 'tool_password_generate'; length?: number | null }
  | { kind: 'tool_random_number'; min?: number | null; max?: number | null }
  | { kind: 'tool_random_pick'; options?: string[] }
  | { kind: 'tool_battery_level' }
  | { kind: 'tool_flashlight'; on: boolean }
  | { kind: 'tool_vibrate' }
  | { kind: 'tool_device_info' }
  | { kind: ToolS5Kind; target?: string | null }
  | { kind: 'list_todos' }
  | { kind: 'complete_todo'; title: string }
  | { kind: 'clear_todos' }
  | { kind: 'add_shopping_item'; name: string; qty?: string | null }
  | { kind: 'list_shopping' }
  | { kind: 'check_shopping_item'; name: string }
  | { kind: 'add_income'; amount: string | number; source?: string | null }
  | { kind: 'list_income'; month?: string | null }
  | { kind: 'add_habit'; name: string }
  | { kind: 'complete_habit'; name: string }
  | { kind: 'list_habits' }
  | { kind: 'list_reminders' }
  | { kind: 'complete_reminder'; text: string }
  | { kind: 'list_calendar'; dateText?: string | null }
  | { kind: 'get_population' }
  | { kind: 'decide'; optionsText: string }
  /* Hey Ali live GPS navigation (Master Upgrade, Phase 5 — Worker D):
   * EN + Roman Urdu (+ Urdu script). `destination` is the spoken place
   * name, never coordinates — geocoding happens in the action, and an
   * unknown place is an honest "not found", never guessed coords. */
  | { kind: 'nav_where_am_i' }
  | { kind: 'nav_track_start' }
  | { kind: 'nav_track_stop' }
  | { kind: 'nav_set_destination'; destination: string }
  | { kind: 'nav_how_far'; destination?: string | null }
  | { kind: 'nav_eta'; destination?: string | null }
  | { kind: 'nav_speed' }
  /* §AG S2 alarm kinds: the set-alarm action also lists/cancels
   * alarms; these have no S2 intent entries, so the parser matches
   * them directly in matchToolsS2. */
  | { kind: 'list_alarms' }
  | { kind: 'cancel_alarm'; alarmId?: string | null }
  | { kind: 'unknown'; raw: string };

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Strip the wake phrase from the start of a transcript. */
export function stripWakePhrase(text: string, wakePhrase: string): string {
  const t = text.trim();
  const w = wakePhrase.trim().toLowerCase();
  if (w && t.toLowerCase().startsWith(w)) return t.slice(w.length).trim().replace(/^[,!]+/, '').trim();
  // C-48 (kept with a note): bare "ali" is stripped as if it were the
  // wake phrase, because STT often hears "Hey Ali" as "Ali". A command
  // genuinely starting with the word "Ali" loses its first word.
  if (/^ali[,\s]/i.test(t)) return t.replace(/^ali[,\s]*/i, '').trim();
  return t;
}

/* ------------------------------------------------------------------ */
/* Base parse: the pre-existing EN + Roman-Urdu + Urdu-script parser  */
/* (9 TXS intents + greeting). Behaviour preserved, except the        */
/* greeting \b bug fix below.                                          */
/* ------------------------------------------------------------------ */

/** WhatsApp 1:1 handoffs (migration v25, backlog §W). The agent opens
 *  the chat and the USER sends — voice: "whatsapp par <target> ko
 *  voice message kar do" (optionally "... ke <what to say>"); text:
 *  "whatsapp par <target> ko message karo <text>". "Call" utterances
 *  are NOT parsed here — turn.ts's channel flow intercepts them first
 *  (parseChannelCallCommand). Returns null when the text is not a
 *  WhatsApp 1:1 command — never a guessed target. */
const WHATSAPP_TOKEN = /(?:whatsapp|واٹس\s*ایپ)/;

function extractWhatsAppTarget(text: string): { name: string | null; phone: string | null } {
  // A raw number anywhere: +92 300 1234567 / 03001234567 / 0300 123 4567.
  const num = text.match(/\+?\d[\d\s-]{6,13}\d/);
  if (num) {
    const digits = num[0].replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 15) return { name: null, phone: num[0].trim() };
  }
  // A single-word name: "whatsapp par <name> ko", "<name> ko whatsapp",
  // "message karo <name> ko", "<name> ko voice message".
  const m = text.match(/whatsapp\s+(?:par|pe|on)\s+([a-z\u0600-\u06FF]+)\s+ko/)
    || text.match(/([a-z\u0600-\u06FF]+)\s+ko\s+whatsapp/)
    || text.match(/(?:message|msg|voice\s*message)\s+(?:karo|kar do|bhej do|bhejo|send karo)\s+([a-z\u0600-\u06FF]+)\s+ko/)
    || text.match(/([a-z\u0600-\u06FF]+)\s+ko\s+(?:voice\s*)?(?:message|msg)/);
  if (m) {
    const name = m[1].toLowerCase();
    if (!['ko', 'par', 'pe', 'message', 'msg', 'voice', 'text', 'karo', 'kar', 'do', 'whatsapp'].includes(name)) {
      return { name: m[1], phone: null };
    }
  }
  return { name: null, phone: null };
}

// WhatsApp message reading (§AC-D, 19 Nov 2026): digest/lookup of
// SYNCED WhatsApp notifications only — never full chat history.
// Fires ONLY for *reading* questions ("kis ka message aaya / kya
// kaha"), never for send commands ("... ko message karo").
function parseWhatsAppMessages(text: string): ParsedCommand | null {
  const t = text.trim();
  // Digest: "aaj whatsapp par kis kis ka message aaya" /
  // "who messaged on whatsapp today".
  if (/whatsapp/i.test(t) && /(kis kis ka|kin ka|kis ka).*(message|msg).*(aaya|aya|aaye|aaya hai)|who.*messag.*whatsapp|whatsapp.*who.*messag/i.test(t)) {
    return { kind: 'whatsapp_message_digest' };
  }
  // Lookup: "ammi ne whatsapp par kya kaha" / "what did ammi say on whatsapp".
  // The name is the token(s) before "ne whatsapp" / after "whatsapp par".
  const m = t.match(/^(.*?)\s+ne\s+whatsapp\s+par\s+kya\s+kaha/i)
    || t.match(/what\s+did\s+(.*?)\s+say\s+on\s+whatsapp/i)
    || t.match(/whatsapp\s+par\s+(.*?)\s+(ka|ki)\s+message\s+aaya/i);
  if (m && m[1] && m[1].trim()) {
    return { kind: 'whatsapp_message_lookup', name: m[1].trim() };
  }
  return null;
}

function parseWhatsApp1to1(text: string): ParsedCommand | null {
  if (!WHATSAPP_TOKEN.test(text)) return null;
  // A "call" in the same utterance belongs to turn.ts's channel flow.
  if (/\bcall\b/.test(text) || /کال/.test(text)) return null;
  const isVoice = /\bvoice\s*(message|msg|note)\b/.test(text) || /وائس\s*(میسج|پیغام)/.test(text);
  const isText = /\b(text|message|msg)\b/.test(text) || /میسج|پیغام/.test(text);
  if (!isVoice && !isText) return null;
  const target = extractWhatsAppTarget(text);
  if (!target.name && !target.phone) return null;
  if (isVoice) {
    const spoken = text.match(/(?:voice\s*(?:message|msg|note))\s+(?:karo|kar do|bhej do|bhejo)\s+ke\s+(.+)$/)?.[1]?.trim() ?? null;
    return { kind: 'whatsapp_1to1', waKind: 'voice', name: target.name, phone: target.phone, text: spoken };
  }
  const message = text.match(/(?:message|msg)\s+(?:karo|kar do|bhej do|bhejo|send karo)\s+(?:ke\s+)?(.+)$/)?.[1]?.trim()
    ?? text.match(/(?:karo|kar do|bhej do|bhejo)\s+ke\s+(.+)$/)?.[1]?.trim()
    ?? null;
  return { kind: 'whatsapp_1to1', waKind: 'text', name: target.name, phone: target.phone, text: message };
}

function parseBase(text: string): ParsedCommand | null {
  // Hey Ali live navigation (Master Upgrade, Phase 5): checked FIRST
  // in the base parser so "how far is my destination" wins over the
  // generic §AG "how far is" tool_route_distance pattern, while
  // "how far is Lahore" still routes there (no "destination" word)
  // and "where am i exactly" still routes to tool_coordinates.
  const nav = matchNavigationCommand(text);
  if (nav) {
    switch (nav.kind) {
      case 'nav_where_am_i': return { kind: 'nav_where_am_i' };
      case 'nav_track_start': return { kind: 'nav_track_start' };
      case 'nav_track_stop': return { kind: 'nav_track_stop' };
      case 'nav_set_destination': return { kind: 'nav_set_destination', destination: nav.destination ?? '' };
      case 'nav_how_far': return { kind: 'nav_how_far', destination: nav.destination ?? null };
      case 'nav_eta': return { kind: 'nav_eta', destination: nav.destination ?? null };
      case 'nav_speed': return { kind: 'nav_speed' };
    }
  }

  // Greeting — English + Roman Urdu + Urdu script. The script tokens
  // end with SCRIPT_END, never \b (probe bug, §2.2).
  if (/^(hello|hi|hey|salam|assalam o alaikum|assalamualaikum|aoa|salams)\b/.test(text)) {
    return { kind: 'greeting' };
  }
  if (new RegExp(`^(?:سلام|السلام علیکم)${SCRIPT_END}`).test(text)) {
    return { kind: 'greeting' };
  }

  // create task: "create task buy milk" / "add task ..." / "task banao ..."
  // Roman Urdu variants: "kaam banao ...", "naya task ...", "task add karo ..."
  let m = text.match(/^(create|add|new)\s+(a\s+)?task\s+(.+)$/)
    || text.match(/^(task|kaam|kaam\s+ka)\s+(banao|add karo|create karo|likho)\s+(.+)$/)
    || text.match(/^naya\s+(task|kaam)\s+(.+)$/)
    || text.match(/^(ٹاسک|کام)\s+(بناؤ|بناو|لکھو)\s+(.+)$/);
  if (m) return { kind: 'create_task', title: (m[3] ?? m[2] ?? '').trim() };

  // reminder: "remind me to call ammi at 5 pm" / "mujhe yaad dilao ..."
  m = text.match(/^remind me to\s+(.+?)(?:\s+at\s+(.+))?$/);
  if (m) return { kind: 'create_reminder', text: m[1].trim(), whenText: m[2]?.trim() ?? null };
  m = text.match(/^(mujhe\s+)?yaad\s+(dilao|dila do|dilana|dila)\s+(.+)$/)
    || text.match(/^reminder\s+(lagao|set karo|banao)\s+(.+)$/)
    || text.match(/^(مجھے\s+)?یاد\s+دلاؤ\s+(.+)$/);
  if (m) return { kind: 'create_reminder', text: (m[3] ?? m[2] ?? '').trim(), whenText: null };

  // alarm: "set alarm for 6 am" / "alarm lagao 6 baje" / "subah 6 baje alarm"
  m = text.match(/^alarm\s+(lagao|set karo)\s+(.+)$/);
  if (m) return { kind: 'set_alarm', timeText: (m[2] ?? '').trim() };
  m = text.match(/^(set\s+(an?\s+)?alarm|alarm)\s+(for\s+)?(.+)$/)
    || text.match(/^(.+?)\s+(baje|bajay)\s+(alarm|alarm lagao)$/);
  if (m) return { kind: 'set_alarm', timeText: (m[4] ?? m[1] ?? '').trim() };

  // calendar: "schedule meeting tomorrow at 3" / "add event ..."
  // Roman Urdu: "meeting schedule karo ...", "event banao ...".
  m = text.match(/^(schedule|add|create)\s+(an?\s+)?(event|meeting|appointment)\s+(.+)$/)
    || text.match(/^(meeting|event|appointment)\s+(schedule karo|banao|set karo)\s+(.+)$/);
  if (m) {
    const rawTitle = (m[4] !== undefined ? `${m[3] ?? ''} ${m[4]}` : `${m[1] ?? ''} ${m[3] ?? ''}`).trim();
    const when = rawTitle.match(/\s+(tomorrow|today|kal|aaj)\s+(at\s+)?.+$/)?.[0]?.trim()
      ?? rawTitle.match(/\s+at\s+.+$/)?.[0]?.trim() ?? null;
    const title = when ? rawTitle.slice(0, rawTitle.length - when.length).trim() : rawTitle;
    return { kind: 'create_calendar_event', title, whenText: when };
  }

  // weather: "weather in Lahore" / "mosam kaisa hai" / "lahore ka mosam"
  if (/weather|mosam|mausam|موسم/.test(text)) {
    const place = text.match(/weather\s+(in|for)\s+(.+)$/)?.[2]?.trim()
      ?? text.match(/^(.+?)\s+(ka|ki)\s+(mosam|mausam|weather)\b/)?.[1]?.trim()
      ?? text.match(/(mosam|mausam)\s+(in|for|mein|main)\s+(.+)$/)?.[3]?.trim()
      ?? null;
    return { kind: 'get_weather', place };
  }

  // silver price (Phase 21): "silver price" / "chandi ki qeemat" /
  // "silver kitne ka hai". A price context word is required — a bare
  // "silver" alone is not a command, never a guessed intent.
  if (/(silver|chandi|چاندی)/.test(text)
    && /(price|rate|qeemat|قیمت|kitne|kya|aaj|today)/.test(text)) {
    return { kind: 'get_silver_price' };
  }

  // brent oil price (Phase 21): "brent price" / "crude oil price" /
  // "oil price". "petrol"/"diesel" stay with the fuel action — this
  // branch needs "brent", "crude" or the words "oil price".
  if (/(brent|crude)/.test(text)
    || (/\boil\b/.test(text) && /(price|rate|qeemat|قیمت|kitne|kya|aaj|today)/.test(text))) {
    return { kind: 'get_brent_price' };
  }

  // qibla direction (Phase 21): "qibla direction" / "qibla kis taraf
  // hai" / "qibla direction in Lahore". The place is optional — with
  // no place the server uses its default city and names it.
  if (/(qibla|qiblah|قبلہ)/.test(text)) {
    const place = text.match(/(qibla|qiblah)\s+(direction\s+)?(in|for|mein|main)\s+(.+)$/)?.[4]?.trim()
      ?? text.match(/^(.+?)\s+(ka|ki|mein|main)\s+(qibla|qiblah)\b/)?.[1]?.trim()
      ?? null;
    return { kind: 'get_qibla_direction', place };
  }

  // dollar price (§AL Stream 2): "dollar price" / "dollar ka rate" /
  // "aaj dollar kitne ka hai" / "usd to pkr" / "ڈالر کی قیمت".
  // A rate/price context word is required — a bare "dollar" alone is
  // not a command, never a guessed intent.
  if (/(dollar|usd|ڈالر)/.test(text)
    && /(price|rate|qeemat|قیمت|kitne|kya|aaj|today|pkr)/.test(text)) {
    return { kind: 'get_dollar_price' };
  }

  // open app (§AL Stream 2): "open TikTok" / "TikTok kholo" /
  // "open TikTok and search cats". Only KNOWN apps resolve —
  // resolveOpenApp returns null for anything else, so an unknown
  // "open …" falls through to `unknown`, never a guessed package.
  // Checked before the YouTube branch so "open youtube" opens the
  // app instead of becoming a search.
  const openApp = resolveOpenApp(text);
  if (openApp) return { kind: 'open_app', entry: openApp.entry, query: openApp.query ?? null };

  // fuel price: "petrol price" / "fuel price" / "diesel price"
  // Roman Urdu: "petrol ka rate (kya hai)", "petrol ki qeemat", "diesel ka rate"
  if (/fuel price|petrol price|diesel price|petrol ka rate|diesel ka rate|petrol ki qeemat|diesel ki qeemat|پیٹرول|ڈیزل/.test(text)) {
    const fuel = /diesel|ڈیزل/.test(text) ? 'diesel' : /petrol|پیٹرول/.test(text) ? 'petrol' : null;
    return { kind: 'get_fuel_price', fuel };
  }

  // youtube search: "youtube par naat sharif dikhao" / "naat sharif
  // youtube par search karo" / "search youtube for cricket" /
  // "یوٹیوب پر نعت شریف دکھاؤ". The trigger words are stripped and
  // the rest is the query. A bare "youtube" with nothing left is NOT
  // a search — it falls through to `unknown`, never a guessed query.
  if (/youtube|یوٹیوب/.test(text)) {
    const query = text
      .replace(/youtube|یوٹیوب/g, '')
      .replace(/\b(search|karo|dikhao|dikhayen|dhoondho|batao|chalao|khol do)\b/g, '')
      .replace(/\b(par|pe|per|for|on)\b/g, '')
      // Urdu-script trigger words ("یوٹیوب پر نعت شریف دکھاؤ"):
      // \b does not work on script, so drop exact tokens instead —
      // never a substring, so "اوپر" keeps its "پر". Tokens are in
      // their NORMALISED forms (normalizeScriptText folds ؤ→و, ئ→ی,
      // so "دکھاؤ" arrives as "دکھاو" and "دکھائیں" as "دکھاییں").
      .split(/\s+/)
      .filter((w) => !['پر', 'پے', 'دکھاو', 'دکھاییں', 'تلاش', 'کرو', 'سرچ', 'چلاو', 'کھول', 'دو', 'بتاو', 'ڈھونڈو'].includes(w))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (query) return { kind: 'youtube_search', query };
  }

  // focus: "start focus for 25 minutes" / "focus shuru karo"
  // Roman Urdu: "focus karo 25 minute", "25 minute focus"
  m = text.match(/^(start|begin)\s+focus(?:\s+for\s+(\d+)\s*(min|minutes?))?$/)
    || text.match(/^focus\s+(shuru karo|start karo|karo)(?:\s+(\d+)\s*minute)?$/)
    || text.match(/^(\d+)\s*(min|minute|minutes?)\s+(focus|focus karo)$/);
  if (m) {
    const digits = [m[1], m[2], m[3]].find((g) => g !== undefined && /^\d+$/.test(g));
    return { kind: 'start_focus', minutes: digits ? parseInt(digits, 10) : null };
  }

  // daily summary
  if (/daily summary|aaj ka summary|day summary|aaj ka khulasa/.test(text)) return { kind: 'get_daily_summary' };

  // TXS / Tempo day (§AB, 19 Nov 2026): "my TXS day" / "mera TXS day"
  // reads the signed-in user's own Tempo state via the bridge.
  if (/txs\s*(day|ka din|da din)|tempo\s*day|my\s+txs|mera\s+txs/.test(text)) return { kind: 'get_txs_overview' };

  // prayer times: "prayer times" / "namaz timings" / "prayer time in Karachi"
  // Roman Urdu: "namaz ka time", "namaz timings lahore", "azan ka time"
  if (/prayer|namaz|azan|نماز/.test(text)) {
    const place = text.match(/prayer times?\s+(in|for)\s+(.+)$/)?.[2]?.trim()
      ?? text.match(/(namaz|prayer)\s+(timings?|time|ka time|ka waqt)\s+(in|for|mein|main)?\s*(.+)$/)?.[4]?.trim()
      ?? text.match(/(namaz|prayer)\s+(in|for)\s+(.+)$/)?.[3]?.trim()
      ?? null;
    return { kind: 'get_prayer_times', place: place || null };
  }

  // WhatsApp 1:1 handoffs (migration v25, backlog §W): the agent opens
  // the chat and the user sends. Checked here (before the S6 tables)
  // so the "whatsapp" keyword routes before any generic pattern.
  // Reading questions are checked FIRST (§AC-D): a "kis ka message
  // aaya / kya kaha" question must never land on the send flow.
  const wm = parseWhatsAppMessages(text);
  if (wm) return wm;

  const wa = parseWhatsApp1to1(text);
  if (wa) return wa;

  // Scroll + reel counter (backlog §Y, 19 Nov 2026): voice scroll of the
  // foreground app's feed ("scroll next" / "agli reel" / "peeche") and
  // "kitni reels dekh li hain?" — Android APK only, consent-gated.
  const scroll = parseScrollIntent(text);
  if (scroll) return scroll;

  // Default dialer (backlog §AA, 19 Nov 2026): call control —
  // "call utha lo" / "call kaat do" / "kis ki call hai" / hold /
  // speaker / mute / missed calls. Checked BEFORE the dial flow:
  // "call kaat do" contains the Roman-Urdu digit word "do" (= 2),
  // which §Z's bare-number branch would otherwise claim as a
  // dictated number. The §Z precedence the patch asked for is kept
  // by the matcher itself — it returns null for every dial token
  // ("call karo" / "dial karo" / "ab ise call karo"), so a
  // "call karo <digits>" still routes to dial_number.
  const dialer = parseDialerIntent(text);
  if (dialer) return dialer;

  // Dictated-number dial flow (§Z, 19 Nov 2026): "dial karo" (with or
  // without the digits in the same utterance), "ab ise call karo"
  // (the number noted earlier this session), or a bare number + call
  // ("0300... ko call karo"). Checked here, after the scroll intent
  // and before the S6 tables — a "call <name>" still routes to the
  // S6 call_contact patterns, never here.
  const dial = parseDialCommand(text);
  if (dial) return dial;

  return null;
}

/* ------------------------------------------------------------------ */
/* Dictated-number dial flow (§Z, 19 Nov 2026).                        */
/*                                                                      */
/* "Hey Ali, dial karo" → ask for the number (greeting by name) →    */
/* user dictates digits → read-back → "haan, done, yahi hai" → dial.  */
/* The read-back IS the confirmation: no separate screen or button.    */
/* Digits come from parseDialledDigits (EN + Roman-Urdu + Urdu-script  */
/* digit words, typed digits, double/triple, tens composition); a      */
/* grouped dictation ("zero three hundred") is ambiguous and yields    */
/* digits: null so the turn asks for digit-by-digit dictation instead  */
/* of guessing.                                                        */
/* ------------------------------------------------------------------ */

/** "dial karo" / "dial kar do" / "number dial karo" / "ڈائل کرو", or a
 *  bare number + "call karo", or "ab ise call karo" (the number noted
 *  earlier this session). Returns null when the text is not a dial
 *  command — a "call <name>" is NOT parsed here (S6 call_contact
 *  owns it) and never becomes a guessed dial. */
export function parseDialCommand(text: string): ParsedCommand | null {
  const hasDial = /\bdial\b/.test(text) || /ڈائل/.test(text);
  const hasCall = /\bcall\b/.test(text) || /کال/.test(text);
  // "ab ise call karo" / "is number ko call karo" — the number noted
  // earlier this session (turn.ts answers "nothing noted" honestly
  // when there is no noted number).
  const notedRef =
    /\b(ise|isay|isko)\b/.test(text) || /\bis\s+number\b/.test(text) || /اس\s*نمبر/.test(text);
  if (notedRef && (hasCall || hasDial)) {
    return { kind: 'dial_number', digits: null, refersToNoted: true };
  }
  if (!hasDial) {
    // A bare number + "call karo" ("03001234567 ko call karo") — a
    // name-less call is a dictated-number dial, not a contact call.
    // Only when digits were actually heard (a valid number, or a
    // garbled/ambiguous dictation the turn must re-ask about); a
    // plain "call karo" with no digits and no noted number is NOT a
    // dial command — it stays unknown.
    if (hasCall) {
      const parsed = parseDialledDigits(text);
      if (parsed.ok) return { kind: 'dial_number', digits: parsed.digits };
      if (parsed.reason !== 'no_digits') return { kind: 'dial_number', digits: null };
    }
    return null;
  }
  const parsed = parseDialledDigits(text);
  if (parsed.ok) return { kind: 'dial_number', digits: parsed.digits };
  return { kind: 'dial_number', digits: null };
}

/** Normalise a short yes/no answer after a read-back: lowercase,
 *  collapsed spaces, trailing punctuation stripped. */
function normaliseReadbackAnswer(text: string): string {
  return text.trim().toLowerCase().replace(/[?!.,،؛]+$/g, '').replace(/\s+/g, ' ').trim();
}

/** Exact yes-equivalents after the number read-back. */
const DIAL_READBACK_YES_EXACT = new Set([
  'haan', 'han', 'ji', 'yes', 'yeah', 'yep', 'yup', 'hanji',
  'haan done', 'done', 'yahi hai', 'yehi hai', 'yahi number hai',
  'haan yahi hai', 'ji yahi hai', 'ji haan', 'han ji', 'ji han',
  'haan done yahi hai', 'done yahi hai',
  'theek hai', 'theek hai yahi hai', 'sahi hai', 'bilkul', 'bilkul yahi hai',
  'haan dial karo', 'haan call karo', 'dial karo', 'call karo', 'kar do',
  'dial kar do', 'call kar do', 'ab ise call karo', 'ise call karo',
  'isko call karo', 'isay call karo', 'is number ko call karo',
  'is number par call karo', 'yes that is it', "that's it", "that's right",
  'yes dial it', 'dial it', 'go ahead', 'karo',
  'ہاں', 'جی', 'یہی ہے', 'ہاں یہی ہے', 'ٹھیک ہے', 'صحیح ہے',
  'ہاں ڈائل کرو', 'اسے کال کرو', 'اب اسے کال کرو',
  'हाँ', 'यही है', 'हाँ यही है',
  'نعم', 'sì', 'va bene', 'esatto',
]);

/**
 * True when the turn answers the number read-back with a yes — "haan,
 * done, yahi hai" (and its EN / Roman-Urdu / Urdu-script equivalents),
 * or "ab ise call karo" / "dial karo" (in read-back context, "dial
 * the noted number"). Only ever called against a pending dial
 * read-back, so a bare "dial karo" here can only mean the noted
 * number — it never dials anything else.
 */
export function isDialReadbackYes(text: string): boolean {
  const t = normaliseReadbackAnswer(text);
  if (!t) return false;
  if (DIAL_READBACK_YES_EXACT.has(t)) return true;
  // "haan, done, yahi hai" in any order / combination ("yes, that's
  // the number", "ji haan", "haan ji").
  if (/^(haan|han|ji|yes|yeah)\b/.test(t) && /\b(done|yahi hai|yehi hai|theek hai|sahi hai|bilkul|right|correct|haan|han|ji)\b/.test(t)) return true;
  // "ab ise call karo" / "is number ko dial karo" — the noted number.
  if (/^(ab\s+)?(ise|isay|isko)\s+(call|dial)\b/.test(t)) return true;
  if (/^is\s+number\s+(ko|par)\s+(call|dial)\b/.test(t)) return true;
  // A bare "dial karo" / "call karo" / "kar do" after the read-back.
  if (/^(dial|call)\s+(karo|kar\s*do|karain|karein|kar\s*dein)\b/.test(t)) return true;
  if (/^kar\s*do$/.test(t)) return true;
  return false;
}

/** Exact wrong-number answers after the read-back ("galat hai",
 *  "wrong number") — the number is re-taken, never dialled. */
const DIAL_WRONG_EXACT = new Set([
  'galat hai', 'ghalat hai', 'galat number hai', 'ghalat number hai',
  'wrong number', 'wrong number hai', 'yeh galat hai', 'ye galat hai',
  'nahi galat hai', 'nahi ye galat hai', 'number galat hai',
  'nahi number galat hai', 'dobara', 'dobara bolo', 'dobara bol dein',
  'phir se', 'phir se bolo',
  'غلط ہے', 'غلط نمبر ہے', 'دوبارہ',
  'गलत है', 'गलत नंबर है',
]);

/**
 * True when the turn says the read-back number is wrong (or asks to
 * dictate again) — the flow re-takes the number instead of dialling.
 * A bare "nahi" is NOT a wrong-number answer here: it is the plain
 * decline, handled by the turn's isNo() (cancel). "Nahi, galat hai"
 * IS wrong (it starts with nahi AND names the error).
 */
export function isDialWrongNumber(text: string): boolean {
  const t = normaliseReadbackAnswer(text);
  if (!t) return false;
  if (DIAL_WRONG_EXACT.has(t)) return true;
  if (/^(dobara|phir se|phir say)\b/.test(t)) return true;
  if (/^(nahi|nahin|no|galat|ghalat|wrong)\b/.test(t) && /\b(galat|ghalat|wrong)\b/.test(t)) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* S6 pattern tables (new intents, Urdu-script gaps, PA/HI/AR/IT).    */
/* ------------------------------------------------------------------ */

/** Language try-order: the detected language first, then the rest in
 *  fixed order. Shared words (kaam, ruk jao, time) resolve to the same
 *  intent in every pack that has them, so order rarely changes the
 *  outcome — it only matters for same-word, different-intent cases,
 *  where the detected language wins. */
function languageOrder(text: string): LanguageId[] {
  const script = detectScript(text);
  const detected = script.language ?? detectLatinLanguage(text);
  const order: LanguageId[] = [];
  if (detected) order.push(detected);
  for (const lang of LANGUAGE_IDS) if (!order.includes(lang)) order.push(lang);
  return order;
}

function mapFuel(raw: string | undefined): 'petrol' | 'diesel' | null {
  if (!raw) return null;
  const f = raw.trim();
  if (/diesel|dizil|ڈیزل|دیزل|डीज़ल|ਡੀਜ਼ਲ|gasolio/i.test(f)) return 'diesel';
  if (/petrol|پیٹرول|بنزین|benzina|पेट्रोल|ਪੈਟਰੋਲ/i.test(f)) return 'petrol';
  return null;
}

function commandFromPatternMatch(match: PatternMatch, now: Date): ParsedCommand | null {
  const g = match.groups;
  const nonEmpty = (v: string | undefined): string | null => (v && v.trim() ? v.trim() : null);
  switch (match.kind) {
    case 'create_task': {
      const title = nonEmpty(g.title);
      return title ? { kind: 'create_task', title } : null;
    }
    case 'create_reminder': {
      const text = nonEmpty(g.text);
      return text ? { kind: 'create_reminder', text, whenText: nonEmpty(g.whenText) } : null;
    }
    case 'set_alarm': {
      const timeText = nonEmpty(g.timeText);
      // §AG: "cancel alarm" / "list my alarm" are list/cancel kinds,
      // not a set-alarm with a nonsense time — return null so the
      // parse continues to the §AG tool matchers (step 3b).
      if (timeText && /^(cancel|list|show|delete|remove|band|mansookh|dikhao|dikhayen|منسوخ|بند|دکھاؤ|دکھائیں)\b/i.test(timeText)) return null;
      return timeText ? { kind: 'set_alarm', timeText } : null;
    }
    case 'create_calendar_event': {
      const title = nonEmpty(g.title);
      return title ? { kind: 'create_calendar_event', title, whenText: nonEmpty(g.whenText) } : null;
    }
    case 'get_weather':
      return { kind: 'get_weather', place: nonEmpty(g.place) };
    case 'get_fuel_price':
      return { kind: 'get_fuel_price', fuel: mapFuel(g.fuel) };
    case 'start_focus': {
      const minutes = g.minutes && /^\d+$/.test(g.minutes) ? parseInt(g.minutes, 10) : null;
      return { kind: 'start_focus', minutes };
    }
    case 'get_daily_summary':
      return { kind: 'get_daily_summary' };
    case 'get_txs_overview':
      return { kind: 'get_txs_overview' };
    case 'get_prayer_times':
      return { kind: 'get_prayer_times', place: nonEmpty(g.place) };
    case 'greeting':
      return { kind: 'greeting' };
    case 'get_time':
      return { kind: 'get_time', timeText: formatDeviceTime(now) };
    case 'get_date':
      return { kind: 'get_date', dateText: formatDeviceDate(now) };
    case 'stop':
      return { kind: 'stop' };
    case 'wait':
      return { kind: 'wait' };
    case 'call_contact': {
      const name = nonEmpty(g.name);
      return name ? { kind: 'call_contact', name } : null;
    }
    case 'add_contact': {
      const name = nonEmpty(g.name);
      const phone = nonEmpty(g.phone);
      return name && phone ? { kind: 'add_contact', name, phone } : null;
    }
    case 'whatsapp_message_digest':
      return { kind: 'whatsapp_message_digest' };
    case 'whatsapp_message_lookup': {
      const name = nonEmpty(g.name);
      return name ? { kind: 'whatsapp_message_lookup', name } : null;
    }
    case 'unknown':
      return null;
  }
}

/** Exact wait-phrase match (Stream 6 completion round). Checked BEFORE
 *  the stop phrases: "wait" / "hold on" / "ek minute" pause the turn
 *  and keep the session alive — they are never a stop.
 *
 * Stream 3 (§A5) fix: BOTH sides are normalised now. Previously only
 * the table phrase was normalised, so a spoken "بَس" (with diacritic)
 * never matched the table's "بس" — the user said "stop" and nothing
 * stopped. */
function matchWaitPhrase(text: string): boolean {
  const bare = normalizeScriptText(text.replace(/[?!.,]+$/, '').trim().toLowerCase());
  for (const lang of LANGUAGE_IDS) {
    for (const phrase of WAIT_PHRASES[lang]) {
      if (bare === normalizeScriptText(phrase.toLowerCase())) return true;
    }
  }
  return false;
}

/** Exact stop-phrase match (Decisions Q7 lists, all six languages).
 *  "no" is a stop phrase ONLY here — the turn processor checks a
 *  pending confirmation before parsing, so a "no" answering "shall I
 *  call?" is a decline, not a stop.
 *
 * Stream 3 (§A5) fix: same as matchWaitPhrase — the input is
 * normalised too, so diacritic/yeh/kaf variants of a stop phrase
 * ("بَس", "رُک جاؤ") stop the assistant. */
function matchStopPhrase(text: string): boolean {
  const bare = normalizeScriptText(text.replace(/[?!.,]+$/, '').trim().toLowerCase());
  for (const lang of LANGUAGE_IDS) {
    for (const phrase of STOP_PHRASES[lang]) {
      if (bare === normalizeScriptText(phrase.toLowerCase())) return true;
    }
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Corrections, bare date words, number words (Stream 3, completion   */
/* round, items 3 + 14). The parser NEVER invents a slot: a           */
/* correction re-runs the last intent with the corrected slot, a bare  */
/* date resolves only when the last intent carries a date, and a       */
/* number word only fills the focus-minutes slot. Anything else is    */
/* still `unknown` + clarification, never a guess.                     */
/* ------------------------------------------------------------------ */

/** Fold non-Latin decimal digits to ASCII (matching only): Devanagari
 *  ०–९, Gurmukhi ੦–੯, Arabic-Indic ٠–٩, Eastern Arabic ۰–۹. Applied
 *  to the normalised matching text in `parseCommand`, so "focus २५
 *  minute" matches the existing `\d+` patterns. */
function foldDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u0A66-\u0A6F]/g, (d) => String(d.charCodeAt(0) - 0x0A66));
}

/** English ones/teens (composition needs them apart from the tens). */
const EN_ONES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const EN_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};

/** Single-word number words, 1–30, for the other five languages.
 *  Roman Urdu / Roman Hindi / Roman Punjabi share most forms; the
 *  Punjabi-distinct forms (ik, tinn, panj, satt, ath, das, vee, tee)
 *  sit alongside them — a shared word resolves to the same number in
 *  every language, so no per-language split is needed here.
 *  Script keys are in NORMALISED form (`normalizeScriptText` folds
 *  آ→ا and ة→ہ, so 'آٹھ' is stored as 'اٹھ' and 'ثلاثة' as 'ثلاثہ'). */
const NUMBER_WORDS: Record<string, number> = {
  ek: 1, ik: 1, do: 2, teen: 3, tinn: 3, chaar: 4, paanch: 5, panch: 5, panj: 5,
  chhe: 6, che: 6, saat: 7, satt: 7, aath: 8, ath: 8, nau: 9, dus: 10, das: 10,
  gyarah: 11, giaran: 11, barah: 12, baran: 12, terah: 13, teran: 13,
  chaudah: 14, chaudan: 14, pandrah: 15, pandran: 15, solah: 16, solan: 16,
  satrah: 17, sataran: 17, atharah: 18, atharan: 18, unnees: 19, unni: 19,
  bees: 20, vee: 20, ikkees: 21, baees: 22, teeis: 23, chaubees: 24,
  pachees: 25, pachee: 25, chhabbees: 26, sattaees: 27, atthaees: 28,
  untees: 29, tees: 30, tee: 30,
  ایک: 1, دو: 2, تین: 3, چار: 4, پانچ: 5, چھ: 6, سات: 7, اٹھ: 8, نو: 9, دس: 10,
  گیارہ: 11, بارہ: 12, تیرہ: 13, چودہ: 14, پندرہ: 15, سولہ: 16, سترہ: 17,
  اٹھارہ: 18, انیس: 19, بیس: 20, پچیس: 25, تیس: 30,
  एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15, सोलह: 16, सत्रह: 17,
  अठारह: 18, उन्नीस: 19, बीस: 20, पच्चीस: 25, तीस: 30,
  ਇੱਕ: 1, ਦੋ: 2, ਤਿੰਨ: 3, ਚਾਰ: 4, ਪੰਜ: 5, ਛੇ: 6, ਸੱਤ: 7, ਅੱਠ: 8, ਨੌਂ: 9,
  ਦਸ: 10, ਪੱਚੀ: 25, ਤੀਹ: 30,
  uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8,
  nove: 9, dieci: 10, undici: 11, dodici: 12, tredici: 13, quattordici: 14,
  quindici: 15, sedici: 16, diciassette: 17, diciotto: 18, diciannove: 19,
  venti: 20, ventuno: 21, ventidue: 22, ventitré: 23, ventiquattro: 24,
  venticinque: 25, ventisei: 26, ventisette: 27, ventotto: 28, ventinove: 29,
  trenta: 30,
  wahid: 1, ithnayn: 2, thalatha: 3, arbaa: 4, khamsa: 5, sitta: 6,
  sabaa: 7, thamaniya: 8, tisaa: 9, ashara: 10,
  واحد: 1, اثنان: 2, ثلاثہ: 3, اربعہ: 4, خمسہ: 5, ستہ: 6, سبعہ: 7,
  ثمانیہ: 8, تسعہ: 9, عشرہ: 10,
};

/** Parse a number-word phrase ("twenty five", "pachees", "venti",
 *  "पच्चीस") to a number, or null. English composes tens + ones
 *  (1–99); the other languages are single-word lookups (1–30). */
export function parseNumberWords(phrase: string): number | null {
  const words = phrase.replace(/-/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  if (words.length === 1) {
    const w = words[0];
    if (EN_ONES[w] !== undefined) return EN_ONES[w];
    if (EN_TENS[w] !== undefined) return EN_TENS[w];
    return NUMBER_WORDS[w] ?? null;
  }
  if (words.length === 2) {
    const tens = EN_TENS[words[0]];
    const ones = EN_ONES[words[1]];
    if (tens !== undefined && ones !== undefined) return tens + ones;
  }
  return null;
}

const FOCUS_WORDS = /(focus|tarkiz|فوکس|फोकस|ਫੋਕਸ|الترکیز|concentrazione)/;
const MINUTE_WORDS = /(?:min|minute|minutes|منٹ|मिनट|ਮਿੰਟ|دقیقہ|daqayiq|daqiqa|minuti)(?=$|[\s,!.؟?])/;

/** Minutes for a focus utterance, from digits ("25 minutes") or
 *  number words ("twenty five minutes", "pachees minute",
 *  "venticinque minuti"), or null. Only ever called on utterances
 *  that mention focus, so a stray "five" in a task title is untouched. */
function extractFocusMinutes(text: string): number | null {
  const digit = text.match(/(\d+)\s*(?:min|minute|minutes|منٹ|मिनट|ਮਿੰਟ|دقیقہ|daqayiq|daqiqa|minuti)(?=$|[\s,!.؟?])/);
  if (digit) return parseInt(digit[1], 10);
  const worded = text.match(
    /([a-z\u0600-\u06FF\u0900-\u097F\u0A00-\u0A7F'’\- ]+?)\s*(?:min|minute|minutes|منٹ|मिनट|ਮਿੰਟ|دقیقہ|daqayiq|daqiqa|minuti)(?=$|[\s,!.؟?])/,
  );
  if (worded) {
    const words = worded[1].trim().split(/\s+/);
    return parseNumberWords(words.slice(-2).join(' '))
      ?? parseNumberWords(words.slice(-1)[0]);
  }
  // "start focus for twenty five" — no minute word, number words at the end.
  if (FOCUS_WORDS.test(text)) {
    return parseNumberWords(text.trim().split(/\s+/).slice(-2).join(' '));
  }
  return null;
}

/** Fill a `start_focus` command's minutes from number words when the
 *  digit patterns left it null. Never overwrites explicit digits. */
function fillFocusMinutes(cmd: ParsedCommand, text: string): ParsedCommand {
  if (cmd.kind === 'start_focus' && cmd.minutes === null) {
    const minutes = extractFocusMinutes(text);
    if (minutes !== null) return { ...cmd, minutes };
  }
  return cmd;
}

/** Bare date words → day offset from `now`. Keys are the normalised
 *  spoken form (script keys post-`normalizeScriptText`). `kal` is
 *  TOMORROW here (follow-ups are future-oriented); `parso` is the day
 *  after tomorrow (+2), `narso` the day after that (+3). */
const DATE_WORD_OFFSETS: Record<string, number> = {
  today: 0, tomorrow: 1, yesterday: -1, 'day after tomorrow': 2, 'day before yesterday': -2,
  aaj: 0, kal: 1, parso: 2, narso: 3,
  اج: 0, کل: 1, پرسوں: 2, نرسوں: 3,
  ajj: 0,
  ਅੱਜ: 0, 'ਕੱਲ੍ਹ': 1, ਪਰਸੋਂ: 2,
  आज: 0, कल: 1, परसों: 2, नरसों: 3,
  'al-yawm': 0, ghadan: 1, ams: -1, "ba'd ghad": 2,
  الیوم: 0, غدا: 1, امس: -1, 'بعد غد': 2,
  oggi: 0, domani: 1, ieri: -1, dopodomani: 2,
};

/** Follow-up prefixes ("and", "what about", "aur", PA "te", AR "wa",
 *  IT "e") stripped before a bare date word is looked up. */
const FOLLOW_UP_PREFIXES = /^(?:and\s+|what about\s+|aur\s+|or\s+|te\s+|wa\s+|e\s+|ਤੇ\s+|ਅਤੇ\s+|और\s+|و\s+|اور\s+|تے\s+)?/;

/** A bare date word/phrase ("aur parso?", "dopodomani", "بعد غد"),
 *  or null. The returned `word` is the spoken form, kept as-is for
 *  `whenText` (the same convention as the old 'tomorrow' branch). */
export function matchBareDate(text: string): { word: string; offset: number } | null {
  const t = text.replace(/[؟?]$/, '').trim().replace(FOLLOW_UP_PREFIXES, '').replace(/^the\s+/, '').trim();
  const offset = DATE_WORD_OFFSETS[t];
  return offset === undefined ? null : { word: t, offset };
}

function addDays(now: Date, offset: number): Date {
  const d = new Date(now);
  d.setDate(d.getDate() + offset);
  return d;
}

/** Correction markers, longest first ("mera matlab" before "no").
 *  Script markers are in NORMALISED form (أ→ا, ي→ی, ة→ہ). A marker
 *  only counts at the START of the utterance, followed by a comma or
 *  space and a non-empty remainder — so a bare "no" (stop) and a word
 *  merely starting with a marker ("not that", "لاہور") never match. */
const CORRECTION_MARKERS: string[] = [
  'mera matlab', 'i meant', 'i mean', 'asl mein', 'galti se', 'galti naal',
  'in realtà', 'intendevo',
  'میرا مطلب', 'اصل میں', 'غلطی سے', 'ਮੇਰਾ ਮਤਲਬ', 'मेरा मतलब', 'गलती से',
  'اقصد', 'اعنی',
  'no', 'nahi', 'nahin', 'sorry', 'actually', 'correction', 'scusa', 'anzi',
  'la', 'non',
  'نہیں', 'نہ', 'ਨਹੀਂ', 'नहीं', 'لا', 'لیس',
].sort((a, b) => b.length - a.length);

/** The remainder after a leading correction marker ("no, in Karachi"
 *  → "in karachi"), or null when there is none. The separator after
 *  the marker may be a Latin comma/space or the Arabic comma ،. */
export function stripCorrectionMarker(text: string): string | null {
  for (const marker of CORRECTION_MARKERS) {
    if (text.startsWith(marker)) {
      const m = text.slice(marker.length).match(/^[,\s،؛]+(.+)$/);
      if (m && m[1].trim()) return m[1].trim();
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Follow-ups (context). The parser NEVER invents a slot.              */
/* ------------------------------------------------------------------ */

const FOLLOW_UP_PLACE_KEYWORDS = /\b(call|weather|mosam|mausam|alarm|remind|task|focus|prayer|namaz|stop|wait|create|schedule|meeting|time|date|کال|موسم|الارم|نماز)\b/;

/** Words that are markers, never places. A bare preposition ("and in")
 *  must not resolve to the place "in". */
const FOLLOW_UP_MARKERS = new Set([
  'and', 'what', 'about', 'aur', 'or', 'in', 'for', 'mein', 'main', 'a', 'di',
  // Negation words are never places.
  'nahi', 'nahin', 'no', 'nope', 'non', 'la', 'na',
  'نہیں', 'نہ', 'ਨਹੀਂ', 'नहीं', 'لا',
]);

/** A bare place candidate from a follow-up ("and in Karachi?",
 *  "what about Karachi?", "Karachi", PA "te Karachi vich?", AR
 *  "wa fi Karachi?", IT "e a Roma?"). Multi-word places need an
 *  explicit marker (and / what about / in / for / ...); a single word
 *  needs none. Returns null when the text is not a bare place. */
function extractFollowUpPlace(text: string): string | null {
  const m = text.match(/^(?:(and|what about|aur|te|wa|e|ਤੇ|ਅਤੇ|और|و|اور|تے)\s+)?(?:(in|for|mein|main|a|di|vich|fi|فی|ਵਿਚ|में)\s+)?(.+)$/);
  if (m && (m[1] || m[2])) {
    const candidate = m[3].replace(/[؟?]$/, '').trim();
    // A trailing postposition is not part of the place ("aur Karachi
    // mein?" is Karachi, not "karachi mein").
    const cleaned = candidate.replace(/\s+(mein|main|men|in|for|vich|fi|فی|ਵਿਚ|में|میں)$/i, '').trim();
    if (!cleaned) return null;
    // A date word is never a place: "and tomorrow?" after weather is a
    // date follow-up, not weather in a place called "tomorrow". Bare
    // dates are resolved by `resolveFollowUp` instead (calendar /
    // reminder / get_date only — weather carries no date slot).
    if (DATE_WORD_OFFSETS[cleaned] !== undefined) return null;
    const words = cleaned.split(/\s+/);
    if (words.length === 1 && FOLLOW_UP_MARKERS.has(words[0])) return null;
    if (words.length >= 1 && words.length <= 3 && /^[\p{L}\p{M}\s\-'.]+$/u.test(cleaned) && !FOLLOW_UP_PLACE_KEYWORDS.test(cleaned)) {
      return cleaned;
    }
    return null;
  }
  if (/^[\p{L}\p{M}]+$/u.test(text) && !FOLLOW_UP_MARKERS.has(text)) return text;
  return null;
}

/**
 * True when the utterance looks like a follow-up attempt ("and ...",
 * "what about ...", "in Karachi?", "tomorrow?", "no, in Karachi?",
 * "aur parso?"). Used by the turn processor to ask a clarifying
 * question ("Which place?") instead of giving the generic unknown
 * reply when the follow-up cannot be resolved. A bare single word is
 * NOT counted — it may just be noise.
 */
export function looksLikeFollowUp(text: string): boolean {
  const t = norm(normalizeScriptText(text));
  // Latin prefixes end with a lookahead (word boundary); script
  // prefixes cannot use \b (it never matches after a non-Latin letter).
  if (/^(and|what about|aur|or|te|wa|e)(?=\s|$)/.test(t)) return true;
  if (/^(ਤੇ|ਅਤੇ|और|و|اور|تے)(?=[\s،]|$)/.test(t)) return true;
  return /^(in|for|mein|main)\s+\S+/.test(t)
    || matchBareDate(t) !== null
    || stripCorrectionMarker(t) !== null;
}

function resolveFollowUp(text: string, context: ConversationContext, now: Date): ParsedCommand | null {
  const last = context.lastIntent;
  if (!last) return null;

  // Bare date word ("aur parso?", "dopodomani", "بعد غد") — resolved
  // against the last intent, never null, and only when that intent
  // carries a date. Weather / fuel / prayer / time / call / task /
  // focus have no date slot: still unknown, never guessed.
  const date = matchBareDate(text);
  if (date) {
    if (last.kind === 'create_calendar_event') {
      return { kind: 'create_calendar_event', title: last.title, whenText: date.word };
    }
    if (last.kind === 'create_reminder') {
      return { kind: 'create_reminder', text: last.text, whenText: date.word };
    }
    if (last.kind === 'get_date') {
      return { kind: 'get_date', dateText: formatDeviceDate(addDays(now, date.offset)) };
    }
    return null;
  }

  // Bare duration after a focus turn ("and twenty five minutes?").
  if (last.kind === 'start_focus' && MINUTE_WORDS.test(text)) {
    const minutes = extractFocusMinutes(text);
    if (minutes !== null) return { kind: 'start_focus', minutes };
  }

  // Bare intent word, slot carried over ("and the weather?" → same place).
  // Intent words cover all six languages (EN/UR/PA/HI/AR/IT).
  if (last.kind === 'get_weather' && /^(?:and\s+|te\s+|wa\s+|e\s+|aur\s+|ਤੇ\s+|ਅਤੇ\s+|और\s+|و\s+|اور\s+|تے\s+)?(?:the\s+)?(weather|mosam|mausam|موسم|الطقس|al-taqs|meteo|tempo|ਮੌਸਮ|मौसम)[؟?]?$/.test(text)) {
    return { kind: 'get_weather', place: context.lastPlace ?? last.place ?? null };
  }
  if (last.kind === 'get_prayer_times' && /^(?:and\s+|te\s+|wa\s+|e\s+|aur\s+|ਤੇ\s+|ਅਤੇ\s+|और\s+|و\s+|اور\s+|تے\s+)?(?:the\s+)?(prayer(?:\s+times?)?|namaz(?:\s+ka\s+time)?|azan(?:\s+ka\s+time)?|نماز|al-salat|الصلاہ|preghiera|ਨਮਾਜ਼|नमाज़)[؟?]?$/.test(text)) {
    return { kind: 'get_prayer_times', place: context.lastPlace ?? last.place ?? null };
  }
  if (last.kind === 'get_fuel_price') {
    const fuelWord = text.match(/^(?:and\s+|te\s+|wa\s+|e\s+|aur\s+|ਤੇ\s+|ਅਤੇ\s+|और\s+|و\s+|اور\s+|تے\s+)?(petrol|diesel|پیٹرول|ڈیزل|benzina|gasolio|al-banzin|al-dizil|البنزین|الدی\u0632ل|ਪੈਟਰੋਲ|ਡੀਜ਼ਲ|पेट्रोल|डीज़ल)[؟?]?$/);
    if (fuelWord) return { kind: 'get_fuel_price', fuel: mapFuel(fuelWord[1]) };
    if (/^(?:and\s+|te\s+|wa\s+|e\s+|aur\s+|ਤੇ\s+|ਅਤੇ\s+|और\s+|و\s+|اور\s+|تے\s+)?(?:the\s+)?fuel\s+price[؟?]?$/.test(text)) {
      return { kind: 'get_fuel_price', fuel: context.lastFuel ?? last.fuel ?? null };
    }
  }

  // Bare place ("and in Karachi?", "Karachi") → same intent, new place.
  const place = extractFollowUpPlace(text);
  if (place && (last.kind === 'get_weather' || last.kind === 'get_prayer_times')) {
    return { kind: last.kind, place };
  }

  return null;
}

/**
 * Slot carry-over for a successfully parsed command: fill a MISSING
 * slot from the previous turn ONLY when the new utterance has no
 * explicit slot and the previous intent is the same kind. Never
 * overwrites an explicit slot, never crosses intent kinds.
 */
function applySlotCarryOver(cmd: ParsedCommand, context: ConversationContext): ParsedCommand {
  const last = context.lastIntent;
  if (!last) return cmd;
  if ((cmd.kind === 'get_weather' || cmd.kind === 'get_prayer_times')
    && cmd.place === null && last.kind === cmd.kind && context.lastPlace) {
    return { ...cmd, place: context.lastPlace };
  }
  if (cmd.kind === 'get_fuel_price' && cmd.fuel === null
    && last.kind === 'get_fuel_price' && context.lastFuel) {
    return { ...cmd, fuel: context.lastFuel };
  }
  if (cmd.kind === 'create_calendar_event' && cmd.whenText === null
    && last.kind === 'create_calendar_event' && last.whenText) {
    return { ...cmd, whenText: last.whenText };
  }
  if (cmd.kind === 'create_reminder' && cmd.whenText === null
    && last.kind === 'create_reminder' && last.whenText) {
    return { ...cmd, whenText: last.whenText };
  }
  // Navigation: "how far is my destination?" / "when will I arrive?"
  // after "my destination is Lahore" reuses that destination — the
  // parser never invents one. An explicit destination always wins.
  if ((cmd.kind === 'nav_how_far' || cmd.kind === 'nav_eta')
    && (cmd.destination === null || cmd.destination === undefined)
    && last.kind === 'nav_set_destination' && last.destination) {
    return { ...cmd, destination: last.destination };
  }
  return cmd;
}

/* ------------------------------------------------------------------ */
/* §AG 100 tools (20 Nov 2026, merge round).                          */
/*                                                                      */
/* Wiring order in parseCore (after the built-ins + S6 tables,         */
/* before the unknown fallback): S2 → S4 → S5 → S6 → S3. S3 runs      */
/* last because its triggers are the most generic ("calculate",        */
/* "discount", "tax") and must lose to a more specific tool. The      */
/* built-ins keep precedence: "add task" is still create_task (TXS),  */
/* "remind me" is still create_reminder, "add calendar event" is      */
/* still create_calendar_event — the local S6 lists never steal them. */
/*                                                                      */
/* S2/S4 patterns are plain substrings, matched word-boundary-aware   */
/* ("lap" must not match "laptop"); S5/S6 patterns are regex sources  */
/* compiled with `i`; S3 uses its own matchToolIntent(). Slots are    */
/* captured best-effort from the utterance; a missing slot is null     */
/* and the ACTION answers `invalid` with guidance — never a guess.    */
/* ------------------------------------------------------------------ */

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Word-boundary-aware substring test (Unicode letters on both sides). */
function substringHit(text: string, pattern: string): boolean {
  const p = pattern.trim().toLowerCase();
  if (!p) return false;
  return new RegExp(`(?<!\\p{L})${escapeRegExp(p)}(?!\\p{L})`, 'u').test(text);
}

function firstSubstringHit(text: string, patterns: string[]): string | null {
  for (const p of patterns) if (substringHit(text, p)) return p;
  return null;
}

/** Text after the first occurrence of `pattern` in `text`, or null. */
function remainderAfter(text: string, pattern: string): string | null {
  const m = text.match(new RegExp(escapeRegExp(pattern.trim().toLowerCase()), 'u'));
  if (!m || m.index === undefined) return null;
  const rest = text.slice(m.index + m[0].length).trim().replace(/^[,\s]+/, '');
  return rest || null;
}

function allNumbers(text: string): number[] {
  return (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

function firstIsoDate(text: string): string | null {
  return text.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
}

/** A genuine time-zone conversion shape: a time + two zones ("3pm
 *  Karachi to London"), or an explicit convert-time phrase. A bare
 *  "what time is it in London" is NOT a conversion — it belongs to
 *  the world clock (the converter would only answer `invalid`
 *  without both zones). */
function parseTzConvert(text: string): { timeText: string; fromZone: string; toZone: string } | null {
  const m = text.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+(.+?)\s+to\s+(.+)$/);
  if (m) return { timeText: m[1].trim(), fromZone: m[2].trim(), toZone: m[3].trim() };
  if (/\bconvert time\b|\btime zone convert\b|time convert karo|ٹائم کنورٹ کرو/.test(text)) {
    return { timeText: '', fromZone: '', toZone: '' };
  }
  return null;
}

function matchToolsS2(text: string): ParsedCommand | null {
  // Alarm list/cancel have no S2 intent entries (set-alarm.ts handles
  // them; the coordinator adds the kinds). "set alarm" must NOT match
  // here — only list/show/cancel phrasings.
  if (/\b(list|show)\b[^.]*\balarms?\b/.test(text)
    || /alarms?\s+(ki\s+)?(list|fehrist)/.test(text)
    || /الارم\s*(دکھاؤ|دکھائیں)/.test(text)
    || /\balarm(s)?\s+dikhao\b/.test(text)) {
    return { kind: 'list_alarms' };
  }
  if (/\bcancel\b[^.]*\balarms?\b/.test(text)
    || /alarm\s+cancel\s+karo/.test(text)
    || /الارم\s*(بند|منسوخ)\s*کرو/.test(text)) {
    return { kind: 'cancel_alarm', alarmId: null };
  }
  // tool_tz_convert first (it shares "what time is it in …" with
  // the world clock), then the rest in file order.
  const ordered = [
    ...TOOLS_S2_INTENTS.filter((e) => e.kind === 'tool_tz_convert'),
    ...TOOLS_S2_INTENTS.filter((e) => e.kind !== 'tool_tz_convert'),
  ];
  for (const entry of ordered) {
    const hit = firstSubstringHit(text, [...entry.patterns.en, ...entry.patterns.ur, ...entry.patterns.roman]);
    if (!hit) continue;
    const kind = entry.kind as ToolS2Kind;
    if (kind === 'tool_tz_convert') {
      const conv = parseTzConvert(text);
      if (!conv) continue; // not a conversion — fall through to the world clock
      return { kind, ...conv };
    }
    switch (kind) {
      case 'tool_countdown_start':
        return { kind, durationText: remainderAfter(text, hit) };
      case 'tool_world_clock':
        return { kind, city: remainderAfter(text, hit) };
      case 'tool_focus_start': {
        const m = text.match(/(\d+)\s*(?:min|minute|minutes|منٹ)/);
        return { kind, minutes: m ? parseInt(m[1], 10) : null };
      }
      case 'tool_date_diff': {
        const dates = text.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
        if (dates.length >= 2) return { kind, fromDate: dates[0], toDate: dates[1] };
        const rest = remainderAfter(text, hit);
        const parts = rest?.split(/\s+and\s+|\s+to\s+/).map((p) => p.trim()).filter(Boolean) ?? [];
        return { kind, fromDate: parts[0] ?? null, toDate: parts[1] ?? null };
      }
      case 'tool_age_calc':
        return { kind, birthDate: firstIsoDate(text) };
      case 'tool_fuel_efficiency': {
        const nums = allNumbers(text);
        return { kind, distanceKm: nums[0] ?? null, fuelLitres: nums[1] ?? null };
      }
      case 'tool_route_save':
        return { kind, label: remainderAfter(text, hit) };
      case 'tool_route_distance': {
        const rest = remainderAfter(text, hit) ?? '';
        const between = rest.match(/^between\s+(.+?)\s+and\s+(.+)$/);
        if (between) return { kind, from: between[1].trim(), to: between[2].trim() };
        const fromSplit = rest.match(/^(.+?)\s+from\s+(.+)$/);
        if (fromSplit) return { kind, from: fromSplit[1].trim(), to: fromSplit[2].trim() };
        return { kind, from: null, to: null };
      }
      default:
        return { kind } as ParsedCommand;
    }
  }
  return null;
}

function matchToolsS4(text: string): ParsedCommand | null {
  for (const entry of TOOLS_S4_INTENTS) {
    const hit = firstSubstringHit(text, [...entry.patterns.en, ...entry.patterns.ur, ...entry.patterns.roman]);
    if (!hit) continue;
    switch (entry.kind) {
      case 'open_tool':
        return { kind: 'open_tool', tool: entry.tool ?? '' };
      case 'tool_password_generate': {
        const m = text.match(/(\d+)\s*(?:char|character|digit)/);
        return { kind: 'tool_password_generate', length: m ? parseInt(m[1], 10) : null };
      }
      case 'tool_random_number': {
        const m = text.match(/between\s+(\d+)\s+and\s+(\d+)/) ?? text.match(/(\d+)\s+to\s+(\d+)/);
        return { kind: 'tool_random_number', min: m ? Number(m[1]) : null, max: m ? Number(m[2]) : null };
      }
      case 'tool_random_pick': {
        const rest = remainderAfter(text, hit) ?? '';
        const options = rest.split(/\s+and\s+|,\s*|\s+or\s+/).map((o) => o.trim()).filter(Boolean);
        return { kind: 'tool_random_pick', options: options.length > 0 ? options : undefined };
      }
      case 'tool_battery_level':
        return { kind: 'tool_battery_level' };
      case 'tool_flashlight': {
        // The off-entry's patterns all carry 'off' / 'بند' / 'band';
        // the on-entry's carry none of those.
        const off = hit.includes('off') || hit.includes('بند') || hit.includes('band');
        return { kind: 'tool_flashlight', on: !off };
      }
      case 'tool_vibrate':
        return { kind: 'tool_vibrate' };
      case 'tool_device_info':
        return { kind: 'tool_device_info' };
      default:
        return null;
    }
  }
  return null;
}

/** Target slot for the S5 network tools: the hostname/URL after the
 *  trigger ("check dns for example.com" → "example.com"), or the host
 *  inside an "is X up" phrasing. Null when there is none — the action
 *  then directs the user to the panel instead of guessing. */
function s5TargetFrom(text: string, m: RegExpMatchArray): string | null {
  const start = (m.index ?? 0) + m[0].length;
  const rest = text.slice(start).trim().replace(/^(for|of|the|a|an)\s+/i, '');
  if (rest) {
    const token = rest.split(/\s+/).find((t) => t.includes('.')) ?? rest.split(/\s+/)[0];
    const cleaned = token?.replace(/[?.,]+$/, '');
    if (cleaned) return cleaned;
  }
  const inner = m[0].match(/^is\s+(?:the\s+|this\s+)?(.+?)\s+(?:up|down)\s*$/);
  if (inner) {
    const host = inner[1].replace(/^(the|this|website)\s+/i, '').trim();
    if (host) return host;
  }
  return null;
}

function matchToolsS5(text: string): ParsedCommand | null {
  for (const entry of TOOLS_S5_INTENTS) {
    for (const p of [...entry.patterns.en, ...entry.patterns.ur, ...entry.patterns.roman]) {
      let re: RegExp;
      try { re = new RegExp(p, 'i'); } catch { continue; }
      const m = text.match(re);
      if (!m || m.index === undefined) continue;
      // Word-boundary guard (both ends): a regex match must not start
      // or end inside a longer word — 'ping .*' must not fire on
      // "shopping list" ('ping' inside 'shopping'), and 'ocr' must
      // not fire inside "democracy".
      const first = m[0][0];
      const last = m[0][m[0].length - 1];
      const before = text[m.index - 1];
      const after = text[m.index + m[0].length];
      if (first && /\p{L}/u.test(first) && before && /\p{L}/u.test(before)) continue;
      if (last && /\p{L}/u.test(last) && after && /\p{L}/u.test(after)) continue;
      return { kind: entry.kind as ToolS5Kind, target: s5TargetFrom(text, m) };
    }
  }
  return null;
}

function matchToolsS6(text: string): ParsedCommand | null {
  for (const entry of TOOLS_S6_INTENTS) {
    for (const p of [...entry.patterns.en, ...entry.patterns.ur, ...entry.patterns.roman]) {
      let re: RegExp;
      try { re = new RegExp(p, 'i'); } catch { continue; }
      const m = text.match(re);
      if (!m) continue;
      const g = (m.groups ?? {}) as Record<string, string | undefined>;
      const clean = (v: string | undefined): string | null => (v && v.trim() ? v.trim() : null);
      const need = (v: string | null): string | null => v;
      switch (entry.kind) {
        case 'list_todos': return { kind: 'list_todos' };
        case 'complete_todo': { const t = need(clean(g.title)); if (!t) continue; return { kind: 'complete_todo', title: t }; }
        case 'clear_todos': return { kind: 'clear_todos' };
        case 'add_shopping_item': { const n = need(clean(g.name)); if (!n) continue; return { kind: 'add_shopping_item', name: n, qty: clean(g.qty) }; }
        case 'list_shopping': return { kind: 'list_shopping' };
        case 'check_shopping_item': { const n = need(clean(g.name)); if (!n) continue; return { kind: 'check_shopping_item', name: n }; }
        case 'add_income': { const a = need(clean(g.amount)); if (!a) continue; return { kind: 'add_income', amount: a, source: clean(g.source) }; }
        case 'list_income': return { kind: 'list_income', month: clean(g.month) };
        case 'add_habit': { const n = need(clean(g.name)); if (!n) continue; return { kind: 'add_habit', name: n }; }
        case 'complete_habit': { const n = need(clean(g.name)); if (!n) continue; return { kind: 'complete_habit', name: n }; }
        case 'list_habits': return { kind: 'list_habits' };
        case 'list_reminders': return { kind: 'list_reminders' };
        case 'complete_reminder': { const t = need(clean(g.text)); if (!t) continue; return { kind: 'complete_reminder', text: t }; }
        case 'list_calendar': {
          let dateText = clean(g.dateText);
          if (!dateText) {
            if (/\bkal\b|کل/.test(text)) dateText = 'tomorrow';
            else if (/\btoday\b|\baaj\b|آج/.test(text)) dateText = 'today';
          }
          return { kind: 'list_calendar', dateText };
        }
        case 'get_population': return { kind: 'get_population' };
        case 'decide': { const o = need(clean(g.optionsText)); if (!o) continue; return { kind: 'decide', optionsText: o }; }
        default: return null;
      }
    }
  }
  return null;
}

/** Positional numbers → the named slots the S3 actions read
 *  (slot order is documented per kind in tools-s3-intents.ts). */
const S3_NUMERIC_SLOTS: Record<string, string[]> = {
  tool_bmi: ['weightKg', 'heightCm'],
  tool_calorie: ['weightKg', 'heightCm', 'ageYears'],
  tool_emi: ['principal', 'annualRate', 'months'],
  tool_interest: ['principal', 'annualRate', 'years'],
  tool_profit_loss: ['costPrice', 'sellingPrice'],
  tool_gst: ['amount', 'ratePct'],
  tool_tax: ['income', 'year'],
  tool_split_bill: ['total', 'people', 'tipPct'],
  tool_unit_price: ['price', 'quantity'],
  tool_discount: ['price', 'discountPct'],
  tool_percentage: ['a', 'b'],
  tool_pace: ['distanceKm', 'minutes', 'seconds'],
  tool_sleep: ['hours'],
  tool_heart_rate: ['bpm'],
  tool_measurements: ['valueCm'],
  tool_exercise: ['reps'],
  tool_workout: ['sets', 'repsPerSet', 'restSeconds'],
  tool_convert_length: ['value'],
  tool_convert_weight: ['value'],
  tool_convert_temperature: ['value'],
  tool_convert_speed: ['value'],
  tool_convert_area: ['value'],
  tool_convert_volume: ['value'],
  tool_currency: ['amount'],
};

function s3FromTo(text: string): { from: string | null; to: string | null } {
  const m = text.match(/^(.*)\s+to\s+(\S+)\s*$/);
  if (!m) return { from: null, to: null };
  const fromToken = m[1].trim().split(/\s+/).pop() ?? '';
  return { from: fromToken || null, to: m[2] || null };
}

function commandFromS3Match(matched: ReturnType<typeof matchToolIntent>, text: string): ParsedCommand | null {
  if (!matched) return null;
  const kind = matched.kind;
  const slots: Record<string, string | number | null> = {};
  const nums = [...matched.numbers];
  const names = S3_NUMERIC_SLOTS[kind] ?? [];
  // BMI / calorie: height in cm rides as the 2nd number when it was
  // spoken in cm; feet+inches arrive pre-folded in heightCm.
  if ((kind === 'tool_bmi' || kind === 'tool_calorie') && matched.heightCm === null && nums.length >= 2) {
    slots.heightCm = nums[1];
    nums.splice(1, 1);
  } else if (matched.heightCm !== null) {
    slots.heightCm = matched.heightCm;
  }
  for (let i = 0; i < names.length && i < nums.length; i += 1) {
    if (slots[names[i]] === undefined) slots[names[i]] = nums[i];
  }
  if (kind === 'tool_water') {
    // "piya/log" → log (numbers[0] is ml); "kitna/today" → today;
    // otherwise target (numbers[0] is the weight in kg).
    if (/piya|piyaa|پیا|\blog\b|drank/.test(text)) { slots.action = 'log'; if (nums[0] !== undefined) slots.ml = nums[0]; }
    else if (/kitna|today|aaj|آج/.test(text)) { slots.action = 'today'; }
    else { slots.action = 'target'; if (nums[0] !== undefined) slots.weightKg = nums[0]; }
  }
  if (kind === 'tool_sleep') {
    slots.action = /soya|slept|سویا/.test(text) ? 'log' : 'today';
  }
  if (kind === 'tool_calorie') {
    if (/female|girl|woman|aurat|khatoon|عورت|لڑکی/.test(text)) slots.sex = 'female';
    else if (/male|man|boy|mard|aadmi|مرد|لڑکا/.test(text)) slots.sex = 'male';
    const act = text.match(/\b(sedentary|light|moderate|active|very active|very_active)\b/);
    if (act) slots.activity = act[1].replace(' ', '_');
  }
  if (kind === 'tool_exercise' || kind === 'tool_workout') {
    const ex = text.match(/push-?ups?|squats?|sit-?ups?|jumping jacks?|plank/);
    if (ex) slots.exercise = ex[0];
  }
  if (kind === 'tool_measurements') {
    const part = text.match(/\b(waist|chest|arm|hip|thigh|neck|kamar|seena|کمر|سینہ)\b/);
    if (part) slots.part = part[1];
  }
  if (kind === 'tool_scientific') slots.expression = matched.rest || null;
  if (kind === 'tool_interest') slots.mode = /compound/.test(text) ? 'compound' : 'simple';
  if (kind === 'tool_gst') slots.mode = /remove|minus|lessen|کم/.test(text) ? 'remove' : 'add';
  if (kind === 'tool_percentage') {
    slots.mode = /what percent|what %|kitne percent|کتنے فیصد/.test(text) ? 'what' : /change|increase|decrease|فرق/.test(text) ? 'change' : 'of';
  }
  if (kind.startsWith('tool_convert_') || kind === 'tool_currency') {
    const ft = s3FromTo(text);
    slots.from = ft.from;
    slots.to = ft.to;
  }
  return { kind, ...slots } as ParsedCommand;
}

/** Try the five §AG tool matchers in order (S2 → S4 → S5 → S6 → S3). */
function parseToolsCommand(text: string): ParsedCommand | null {
  return matchToolsS2(text)
    ?? matchToolsS4(text)
    ?? matchToolsS5(text)
    ?? matchToolsS6(text)
    ?? commandFromS3Match(matchToolIntent(text), text);
}

/** True for every §AG tool kind (turn.ts speaks the action's own
 *  message for these instead of the generic acknowledgement). */
export function isToolCommandKind(kind: string): boolean {
  if (kind === 'open_tool' || kind.startsWith('tool_')) return true;
  // Master Upgrade Phase 5: navigation actions build the live answer
  // (real place / road distance / ETA / speed) — the generic template
  // is only an acknowledgement and would throw the live data away.
  if (kind.startsWith('nav_')) return true;
  if (kind === 'list_alarms' || kind === 'cancel_alarm') return true;
  return [
    'list_todos', 'complete_todo', 'clear_todos',
    'add_shopping_item', 'list_shopping', 'check_shopping_item',
    'add_income', 'list_income', 'add_habit', 'complete_habit', 'list_habits',
    'list_reminders', 'complete_reminder', 'list_calendar',
    'get_population', 'decide',
  ].includes(kind);
}

/* ------------------------------------------------------------------ */
/* Entry point.                                                        */
/* ------------------------------------------------------------------ */

/**
 * Parse a transcript into a command.
 * @param input raw transcript (wake phrase is stripped here)
 * @param wakePhrase the active wake phrase (default "Hey Ali")
 * @param context conversation context for follow-up resolution + slot
 *   carry-over (optional — without it the parser is single-shot, as
 *   before). The context is READ, never written, here.
 * @param now device clock for get_time / get_date (tests pass a fixed date)
 */
export function parseCommand(
  input: string,
  wakePhrase: string = DEFAULT_WAKE_PHRASE,
  context?: ConversationContext,
  now: Date = new Date(),
): ParsedCommand {
  const raw = stripWakePhrase(input, wakePhrase);
  // Normalise for matching only (Arabic-script spelling folds to the
  // canonical Urdu forms used in the S6 tables; Latin lower-casing;
  // non-Latin digits fold to ASCII; one trailing ?/؟ is dropped so
  // $-anchored patterns match questions too). `raw` is kept for the
  // unknown case.
  const text = foldDigits(normalizeScriptText(norm(raw))).replace(/[؟?]$/, '');
  if (!text) return { kind: 'unknown', raw: input };
  return parseCore(text, input, context, now, true);
}

/**
 * The parse pipeline over already-normalised text. `allowCorrection`
 * is false for the recursive correction call, so a correction can
 * never re-enter itself. Steps, in order:
 * 1. Base parser (EN + Roman Urdu + Urdu script, 9 intents + greeting).
 * 2. S6 pattern tables, detected language first.
 * 3. Wait-phrase exact match (Stream 6 — BEFORE stop: pausing is not
 *    stopping), then stop-phrase exact match (Decisions Q7). A bare
 *    "no" is a stop here, never a correction.
 * 4. Correction: "no, in Karachi" strips the marker and re-runs the
 *    remainder through this same pipeline (full command or follow-up).
 * 5. Follow-up resolution against the conversation context.
 * 6. Focus number-word fallback ("start focus for twenty five minutes").
 */
function parseCore(
  text: string,
  rawInput: string,
  context: ConversationContext | undefined,
  now: Date,
  allowCorrection: boolean,
): ParsedCommand {
  // 1. Base parser (EN + Roman Urdu + Urdu script, 9 intents + greeting).
  const base = parseBase(text);
  if (base) {
    const filled = fillFocusMinutes(base, text);
    return context ? applySlotCarryOver(filled, context) : filled;
  }

  // 2. S6 pattern tables, detected language first (new intents,
  //    Urdu-script gaps, PA / HI / AR / IT).
  for (const lang of languageOrder(text)) {
    const hit = matchIntent(text, lang);
    if (hit) {
      const cmd = commandFromPatternMatch(hit, now);
      if (cmd) {
        const filled = fillFocusMinutes(cmd, text);
        return context ? applySlotCarryOver(filled, context) : filled;
      }
    }
  }

  // 3. Wait-phrase exact match (BEFORE stop: pausing is not stopping),
  //    then stop-phrase exact match (Decisions Q7). (Stream 6, untouched.)
  if (matchWaitPhrase(text)) return { kind: 'wait' };
  if (matchStopPhrase(text)) return { kind: 'stop' };

  // 3b. §AG 100 tools (S2 → S4 → S5 → S6 → S3). Built-ins above keep
  //     precedence; a tool match returns here, before the unknown
  //     fallback. Corrections (step 4) re-run the remainder through
  //     this same pipeline, so "no, start timer 5 minutes" works.
  const tools = parseToolsCommand(text);
  if (tools) {
    return context ? applySlotCarryOver(tools, context) : tools;
  }

  // 4. Correction — re-run the remainder with the corrected slot.
  //    Only the remainder is re-parsed, and only once (no recursion
  //    into a second correction), so "no, in Karachi" after weather in
  //    Lahore becomes get_weather/Karachi, while a bare "no" never
  //    reaches here (step 3 already returned `stop`).
  if (allowCorrection) {
    const remainder = stripCorrectionMarker(text);
    if (remainder) {
      const corrected = parseCore(remainder, rawInput, context, now, false);
      if (corrected.kind !== 'unknown') return corrected;
    }
  }

  // 5. Follow-up resolution against the conversation context.
  if (context) {
    const followUp = resolveFollowUp(text, context, now);
    if (followUp) return followUp;
  }

  // 6. Focus with number words ("start focus for twenty five minutes"
  //    matches no digit pattern; the minutes come from the words).
  if (FOCUS_WORDS.test(text)) {
    const minutes = extractFocusMinutes(text);
    if (minutes !== null) return { kind: 'start_focus', minutes };
  }

  // 7. S3 (G19/G20): regional packs (Sindhi / Pashto / Balochi /
  //    Punjabi — basic coverage) + Urdu-English code-switching.
  //    Runs last so no existing pattern is shadowed. A mixed question
  //    about WHEN something is ("meeting kab hai") is a date question,
  //    never a new event.
  const regional = matchRegionalOrMixed(text);
  if (regional) {
    switch (regional.intent) {
      case 'get_time':
        return { kind: 'get_time', timeText: formatDeviceTime(now) };
      case 'get_date':
        return { kind: 'get_date', dateText: regional.dateWord ?? formatDeviceDate(now) };
      case 'stop':
        return { kind: 'stop' };
      case 'greeting':
        return { kind: 'greeting' };
      case 'call_contact':
        return regional.name ? { kind: 'call_contact', name: regional.name } : { kind: 'unknown', raw: rawInput };
    }
  }

  return { kind: 'unknown', raw: rawInput };
}

/** Human-readable reply for a parsed command, per language.
 *  Routes through S6's reply templates (`replies.ts`) — no inline
 *  English strings here any more. English output is byte-identical to
 *  the old `describeCommand` (S6 verified). */
export function describeCommand(
  cmd: ParsedCommand,
  language: LanguageId = 'en',
  opts?: { variant?: 'script' | 'roman' },
): string {
  // §Z: the dial flow speaks through its dedicated read-back / ask
  // replies (the read-back IS the confirmation), never through the
  // template tables.
  if (cmd.kind === 'dial_number') {
    const variant = opts?.variant ?? 'script';
    return cmd.digits
      ? dialReadbackReply(cmd.digits, null, language, variant)
      : dialAskNumberReply(language, variant);
  }
  return describeReply(cmd, language, opts);
}

/* ------------------------------------------------------------------ */
/* Ambiguous-contact clarification (§X, call intents only).            */
/*                                                                      */
/* After "call Am" matches several similar contacts, the turn          */
/* processor asks which one (each match listed with its saved name    */
/* AND number) and keeps the matches as pending state. The user's      */
/* next turn is resolved HERE — never a guess:                         */
/*   1. a phone number (or its last 7+ digits) picks that contact;    */
/*   2. an exact name among the matches picks it ("Ammi" when the     */
/*      matches are Ammi + Amjad);                                    */
/*   3. an ordinal picks by position ("pehla" / "first" → first,      */
/*      "dusra" / "second" → second, "teesra" / "third" → third);    */
/*   4. anything else → null, and the turn processor re-asks with    */
/*      the same list instead of dialling anyone.                     */
/* ------------------------------------------------------------------ */

export interface AmbiguousContactMatch {
  name: string;
  phone: string;
}

const ORDINAL_WORDS: Array<{ words: string[]; index: number }> = [
  { words: ['pehla', 'pehley', 'pehle', 'first', '1st', 'ek'], index: 0 },
  { words: ['dusra', 'dusri', 'dusre', 'second', '2nd', 'do'], index: 1 },
  { words: ['teesra', 'teesri', 'teesre', 'third', '3rd', 'teen'], index: 2 },
];

function digitsOf(value: string): string {
  return value.replace(/\D/g, '');
}

export function resolveAmbiguousChoice(
  text: string,
  matches: AmbiguousContactMatch[],
): AmbiguousContactMatch | null {
  if (!Array.isArray(matches) || matches.length === 0) return null;
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw) return null;
  const lower = ` ${raw.toLowerCase().replace(/[?!.,]+$/g, '')} `;

  // 1. A number (or its last 7+ digits) — "03001234567", "1234567 wala".
  const digitRuns = raw.match(/\d[\d\s-]{6,}\d|\d{7,}/g) ?? [];
  for (const run of digitRuns) {
    const digits = digitsOf(run);
    if (digits.length < 7) continue;
    const hit = matches.find((m) => {
      const phoneDigits = digitsOf(m.phone);
      return phoneDigits.endsWith(digits) || digits.endsWith(phoneDigits);
    });
    if (hit) return hit;
  }

  // 2. An exact name among the matches — "Ammi" when Ammi + Amjad matched.
  const query = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  const byName = matches.find((m) => m.name.trim().toLowerCase() === query);
  if (byName) return byName;

  // 3. An ordinal — "pehla", "dusra wala", "second one". Only a bare
  // ordinal (or ordinal + wala/wali/one/number) counts: "ek minute"
  // (wait) must never pick the first match by accident.
  for (const { words, index } of ORDINAL_WORDS) {
    if (words.some((w) =>
      lower.trim() === w
      || lower.includes(` ${w} wala `)
      || lower.includes(` ${w} wali `)
      || lower.includes(` ${w} one `)
      || lower.includes(` ${w} number `),
    )) {
      return matches[index] ?? null;
    }
  }
  return null;
}
