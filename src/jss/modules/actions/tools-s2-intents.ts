// @ts-nocheck
/**
 * Tools §AG Stream 2 — voice intent patterns (EN + Urdu script + Roman Urdu).
 *
 * The COORDINATOR wires these into src/modules/command-engine/parser.ts
 * (or language-patterns.ts): each entry is { kind, patterns: { en, ur,
 * roman } } — a case-insensitive substring/regex match on the
 * normalised transcript, in the parser's existing order (after the
 * built-in intents, before the `unknown` fallback). Slots are captured
 * by the regex groups named in `slotPattern` where given; the parser
 * fills the command fields the actions in tools-s2-time.ts /
 * tools-s2-travel.ts read (durationText, city, fromDate, toDate,
 * birthDate, asOfDate, fromZone, toZone, timeText, minutes,
 * distanceKm, fuelLitres, from, to, label).
 *
 * CAUTION: `start focus` already parses to the built-in `start_focus`
 * kind — that action now falls back to the LOCAL timer when TXS is not
 * connected, so no new pattern is needed for it. `tool_focus_start`
 * below is only for the explicit "local focus" phrasing.
 */
export interface ToolsS2IntentPattern {
  kind: string;
  patterns: { en: string[]; ur: string[]; roman: string[] };
  /** Optional slot hints for the coordinator's parser wiring. */
  slots?: string[];
}

export const TOOLS_S2_INTENTS: ToolsS2IntentPattern[] = [
  { kind: 'tool_stopwatch_start', patterns: { en: ['start stopwatch', 'start the stopwatch'], ur: ['سٹاپ واچ شروع کرو', 'سٹاپ واچ چلاؤ'], roman: ['stopwatch shuru karo', 'stopwatch chalao'] } },
  { kind: 'tool_stopwatch_stop', patterns: { en: ['stop stopwatch', 'stop the stopwatch'], ur: ['سٹاپ واچ روکو', 'سٹاپ واچ بند کرو'], roman: ['stopwatch roko', 'stopwatch band karo'] } },
  { kind: 'tool_stopwatch_lap', patterns: { en: ['lap', 'record lap', 'stopwatch lap'], ur: ['لیپ ریکارڈ کرو'], roman: ['lap record karo', 'lap lo'] } },
  { kind: 'tool_stopwatch_reset', patterns: { en: ['reset stopwatch'], ur: ['سٹاپ واچ ری سیٹ کرو'], roman: ['stopwatch reset karo'] } },
  { kind: 'tool_countdown_start', patterns: { en: ['start timer', 'set timer', 'start countdown'], ur: ['ٹائمر لگاؤ', 'ٹائمر شروع کرو'], roman: ['timer lagao', 'timer shuru karo'] }, slots: ['durationText'] },
  { kind: 'tool_countdown_cancel', patterns: { en: ['cancel timer', 'stop timer'], ur: ['ٹائمر بند کرو'], roman: ['timer band karo', 'timer cancel karo'] } },
  { kind: 'tool_world_clock', patterns: { en: ['what time is it in', 'time in', 'world clock'], ur: ['وقت کیا ہے', 'ورلڈ کلاک'], roman: ['waqt kya hai', 'world clock dikhao'] }, slots: ['city'] },
  { kind: 'tool_focus_start', patterns: { en: ['start local focus', 'local focus timer'], ur: ['لوکل فوکس شروع کرو'], roman: ['local focus shuru karo'] }, slots: ['minutes'] },
  { kind: 'tool_focus_stop', patterns: { en: ['stop focus timer', 'stop local focus'], ur: ['فوکس ٹائمر بند کرو'], roman: ['focus timer band karo'] } },
  { kind: 'tool_date_diff', patterns: { en: ['days between', 'how many days between', 'date difference'], ur: ['دنوں کا فرق', 'کتنے دن ہیں'], roman: ['dinon ka farq', 'kitne din hain'] }, slots: ['fromDate', 'toDate'] },
  { kind: 'tool_age_calc', patterns: { en: ['how old am i', 'calculate my age', 'what is my age'], ur: ['میری عمر کتنی ہے', 'عمر بتاؤ'], roman: ['meri umar kitni hai', 'umar batao'] }, slots: ['birthDate'] },
  { kind: 'tool_tz_convert', patterns: { en: ['convert time', 'time zone convert', 'what time is it in', 'convert'], ur: ['ٹائم کنورٹ کرو'], roman: ['time convert karo'] }, slots: ['timeText', 'fromZone', 'toZone'] },
  { kind: 'tool_speed', patterns: { en: ['what is my speed', 'how fast am i going', 'my speed'], ur: ['میری سپیڈ کتنی ہے', 'میں کتنی تیز جا رہا ہوں'], roman: ['meri speed kitni hai', 'main kitni tez ja raha hoon'] } },
  { kind: 'tool_running_start', patterns: { en: ['start running', 'start run tracker'], ur: ['رننگ شروع کرو'], roman: ['running shuru karo'] } },
  { kind: 'tool_running_stop', patterns: { en: ['stop running', 'finish run'], ur: ['رننگ ختم کرو'], roman: ['running khatam karo'] } },
  { kind: 'tool_distance', patterns: { en: ['how far have i gone', 'distance covered', 'how much distance'], ur: ['کتنا فاصلہ طے کیا'], roman: ['kitna fasla tay kiya'] } },
  { kind: 'tool_compass', patterns: { en: ['which direction', 'show compass', 'compass'], ur: ['کمپاس دکھاؤ', 'کس سمت میں ہوں'], roman: ['compass dikhao', 'kis simt mein hoon'] } },
  { kind: 'tool_altimeter', patterns: { en: ['what is my altitude', 'how high am i', 'altitude'], ur: ['اونچائی کتنی ہے'], roman: ['oonchai kitni hai'] } },
  { kind: 'tool_coordinates', patterns: { en: ['my coordinates', 'my location coordinates', 'gps coordinates', 'where am i exactly'], ur: ['میرے کوآرڈینیٹس', 'میری لوکیشن کیا ہے'], roman: ['mere coordinates', 'meri location kya hai'] } },
  { kind: 'tool_trip_start', patterns: { en: ['start trip', 'start trip meter'], ur: ['ٹرپ شروع کرو'], roman: ['trip shuru karo'] } },
  { kind: 'tool_trip_stop', patterns: { en: ['stop trip', 'end trip'], ur: ['ٹرپ ختم کرو'], roman: ['trip khatam karo'] } },
  { kind: 'tool_trip_status', patterns: { en: ['trip status', 'how is my trip going'], ur: ['ٹرپ کی صورتحال'], roman: ['trip ki surat-e-haal'] } },
  { kind: 'tool_fuel_efficiency', patterns: { en: ['fuel efficiency', 'mileage', 'how much mileage'], ur: ['فیول ایفیشنسی', 'مائلیج کتنی ہے'], roman: ['fuel efficiency', 'mileage kitni hai'] }, slots: ['distanceKm', 'fuelLitres'] },
  { kind: 'tool_steps', patterns: { en: ['how many steps', 'step count', 'my steps today'], ur: ['آج کتنے قدم چلے', 'سٹیپس کتنے ہیں'], roman: ['aaj kitne qadam chale', 'steps kitne hain'] } },
  { kind: 'tool_route_start', patterns: { en: ['start route tracking', 'track my route'], ur: ['روٹ ٹریکنگ شروع کرو'], roman: ['route tracking shuru karo'] } },
  { kind: 'tool_route_stop', patterns: { en: ['stop route tracking'], ur: ['روٹ ٹریکنگ بند کرو'], roman: ['route tracking band karo'] } },
  { kind: 'tool_route_save', patterns: { en: ['save route', 'save my route'], ur: ['روٹ سیو کرو'], roman: ['route save karo'] }, slots: ['label'] },
  { kind: 'tool_route_distance', patterns: { en: ['distance between', 'how far is'], ur: ['فاصلہ کتنا ہے'], roman: ['fasla kitna hai'] }, slots: ['from', 'to'] },
];
