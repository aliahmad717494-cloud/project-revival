// @ts-nocheck
/**
 * Tools §AG Stream 2 — voice reply strings (EN + Urdu script + Roman Urdu).
 *
 * The COORDINATOR merges these into src/modules/command-engine/replies.ts
 * (same shape as the existing template tables). Keys are the new intent
 * kinds; each value is a function of the slots the action computed, so
 * the spoken reply never invents a number — the action's message is
 * the source of truth and these templates only rephrase it.
 *
 * NOTE: the actions return full `done_locally` messages already, so
 * the turn processor speaks the action message; these strings are the
 * describeReply templates for the pre-action acknowledgement path.
 * `set_alarm` / `start_focus` templates in replies.ts must ALSO be
 * updated by the coordinator: set_alarm no longer says "not wired to
 * a device alarm", and start_focus no longer says "not connected yet"
 * when the local timer is the fallback.
 */
export type ToolsS2Lang = 'en' | 'ur' | 'roman';

export const TOOLS_S2_STRINGS: Record<string, Record<ToolsS2Lang, string>> = {
  tool_stopwatch_start: { en: 'Stopwatch started.', ur: 'سٹاپ واچ شروع ہو گئی۔', roman: 'Stopwatch shuru ho gayi.' },
  tool_stopwatch_stop: { en: 'Stopwatch stopped.', ur: 'سٹاپ واچ رک گئی۔', roman: 'Stopwatch ruk gayi.' },
  tool_stopwatch_lap: { en: 'Lap recorded.', ur: 'لیپ ریکارڈ ہو گیا۔', roman: 'Lap record ho gaya.' },
  tool_stopwatch_reset: { en: 'Stopwatch reset.', ur: 'سٹاپ واچ ری سیٹ ہو گئی۔', roman: 'Stopwatch reset ho gayi.' },
  tool_countdown_start: { en: 'Countdown started. I will ring when it ends — keep the tab open on the web.', ur: 'کاؤنٹ ڈاؤن شروع ہو گیا۔ ختم ہونے پر الارم بجے گا — ویب پر ٹیب کھلا رکھیں۔', roman: 'Countdown shuru ho gaya. Khatam hone par alarm bajega — web par tab khula rakhain.' },
  tool_countdown_cancel: { en: 'Countdown cancelled.', ur: 'کاؤنٹ ڈاؤن منسوخ ہو گیا۔', roman: 'Countdown cancel ho gaya.' },
  tool_world_clock: { en: 'Here is the world clock.', ur: 'ورلڈ کلاک یہ ہے۔', roman: 'World clock yeh hai.' },
  tool_focus_start: { en: 'Local focus timer started on this device.', ur: 'لوکل فوکس ٹائمر اس ڈیوائس پر شروع ہو گیا۔', roman: 'Local focus timer is device par shuru ho gaya.' },
  tool_focus_stop: { en: 'Focus timer stopped.', ur: 'فوکس ٹائمر رک گیا۔', roman: 'Focus timer ruk gaya.' },
  tool_date_diff: { en: 'Here is the difference between the two dates.', ur: 'دونوں تاریخوں کا فرق یہ ہے۔', roman: 'Dono tareekhon ka farq yeh hai.' },
  tool_age_calc: { en: 'Here is the age.', ur: 'عمر یہ ہے۔', roman: 'Umar yeh hai.' },
  tool_tz_convert: { en: 'Here is the converted time.', ur: 'کنورٹ شدہ وقت یہ ہے۔', roman: 'Convert shuda waqt yeh hai.' },
  tool_speed: { en: 'Checking your GPS speed.', ur: 'آپ کی GPS سپیڈ چیک کر رہا ہوں۔', roman: 'Aap ki GPS speed check kar raha hoon.' },
  tool_running_start: { en: 'Running tracker started.', ur: 'رننگ ٹریکر شروع ہو گیا۔', roman: 'Running tracker shuru ho gaya.' },
  tool_running_stop: { en: 'Running finished.', ur: 'رننگ ختم ہو گئی۔', roman: 'Running khatam ho gayi.' },
  tool_distance: { en: 'Here is the distance covered.', ur: 'طے شدہ فاصلہ یہ ہے۔', roman: 'Tay shuda fasla yeh hai.' },
  tool_compass: { en: 'Checking the compass.', ur: 'کمپاس چیک کر رہا ہوں۔', roman: 'Compass check kar raha hoon.' },
  tool_altimeter: { en: 'Checking your altitude.', ur: 'آپ کی اونچائی چیک کر رہا ہوں۔', roman: 'Aap ki oonchai check kar raha hoon.' },
  tool_coordinates: { en: 'Checking your GPS coordinates.', ur: 'آپ کے GPS کوآرڈینیٹس چیک کر رہا ہوں۔', roman: 'Aap ke GPS coordinates check kar raha hoon.' },
  tool_trip_start: { en: 'Trip meter started.', ur: 'ٹرپ میٹر شروع ہو گیا۔', roman: 'Trip meter shuru ho gaya.' },
  tool_trip_stop: { en: 'Trip finished.', ur: 'ٹرپ ختم ہو گیا۔', roman: 'Trip khatam ho gaya.' },
  tool_trip_status: { en: 'Here is your trip status.', ur: 'آپ کے ٹرپ کی صورتحال یہ ہے۔', roman: 'Aap ke trip ki surat-e-haal yeh hai.' },
  tool_fuel_efficiency: { en: 'Here is the fuel efficiency.', ur: 'فیول ایفیشنسی یہ ہے۔', roman: 'Fuel efficiency yeh hai.' },
  tool_steps: { en: 'Checking your step count.', ur: 'آپ کے سٹیپس چیک کر رہا ہوں۔', roman: 'Aap ke steps check kar raha hoon.' },
  tool_route_start: { en: 'Route tracking started.', ur: 'روٹ ٹریکنگ شروع ہو گئی۔', roman: 'Route tracking shuru ho gayi.' },
  tool_route_stop: { en: 'Route tracking stopped.', ur: 'روٹ ٹریکنگ رک گئی۔', roman: 'Route tracking ruk gayi.' },
  tool_route_save: { en: 'Route saved.', ur: 'روٹ سیو ہو گیا۔', roman: 'Route save ho gaya.' },
  tool_route_distance: { en: 'Here is the distance.', ur: 'فاصلہ یہ ہے۔', roman: 'Fasla yeh hai.' },
  // Updated templates the coordinator applies to the EXISTING kinds:
  set_alarm_new: { en: 'Alarm set. It will ring at the time you asked — on the web keep the tab open; in the app it rings in the background too.', ur: 'الارم لگ گیا۔ مقررہ وقت پر بجے گا — ویب پر ٹیب کھلا رکھیں؛ ایپ میں بیک گراؤنڈ میں بھی بجے گا۔', roman: 'Alarm lag gaya. Muqarrar waqt par bajega — web par tab khula rakhain; app mein background mein bhi bajega.' },
  start_focus_local_new: { en: 'TXS is not connected, so I started a local focus timer on this device instead.', ur: 'TXS منسلک نہیں ہے، اس لیے میں نے اس ڈیوائس پر لوکل فوکس ٹائمر شروع کر دیا۔', roman: 'TXS connected nahi hai, is liye maine is device par local focus timer shuru kar diya.' },
};

export function toolsS2String(kind: string, lang: ToolsS2Lang): string {
  return TOOLS_S2_STRINGS[kind]?.[lang] ?? TOOLS_S2_STRINGS[kind]?.en ?? '';
}
