// @ts-nocheck
/**
 * Tools §AG Stream 6 — voice reply strings (EN + Urdu script + Roman
 * Urdu). The coordinator merges these into
 * src/modules/command-engine/replies.ts; this file is the single
 * source so the merge is mechanical. Keys are the S6 action names.
 * No string ever claims a TXS save, a server save, or a live number.
 */
export type S6Lang = 'en' | 'ur';
export type S6Variant = 'script' | 'roman';

export interface S6Strings {
  en: string;
  ur: string;
  roman: string;
}

function s(en: string, ur: string, roman: string): S6Strings {
  return { en, ur, roman };
}

/** Pick the string for the turn's language/variant. */
export function s6(key: keyof typeof S6_STRINGS, lang: S6Lang, variant: S6Variant): string {
  const row = S6_STRINGS[key];
  if (lang === 'ur') return variant === 'roman' ? row.roman : row.ur;
  return row.en;
}

export const S6_STRINGS = {
  /* #91 To-Do List (local list; voice lists / completes / clears) */
  todos_empty: s(
    'Your to-do list is empty. Nothing to do.',
    'آپ کی کرنے والی فہرست خالی ہے۔ کچھ نہیں کرنا۔',
    'Aap ki karne wali fehrist khaali hai. Kuch nahi karna.',
  ),
  todos_list: s(
    'Your to-dos: {list}',
    'آپ کے کام: {list}',
    'Aap ke kaam: {list}',
  ),
  todo_done: s(
    'Done — “{title}” is ticked off your to-do list.',
    'ہو گیا — “{title}” آپ کی فہرست سے مکمل کر دیا گیا۔',
    'Ho gaya — “{title}” aap ki fehrist se mukammal kar diya gaya.',
  ),
  todo_not_found: s(
    'I could not find an open to-do matching “{title}”. Nothing was ticked off.',
    'مجھے “{title}” سے ملتا جلتا کوئی کھلا کام نہیں ملا۔ کچھ مکمل نہیں کیا گیا۔',
    'Mujhe “{title}” se milta julta koi khula kaam nahi mila. Kuch mukammal nahi kiya gaya.',
  ),
  todos_cleared: s(
    'Cleared {count} completed to-do(s).',
    '{count} مکمل کام صاف کر دیے گئے۔',
    '{count} mukammal kaam saaf kar diye gaye.',
  ),
  todos_none_completed: s(
    'No completed to-dos to clear.',
    'صاف کرنے کے لیے کوئی مکمل کام نہیں ہے۔',
    'Saaf karne ke liye koi mukammal kaam nahi hai.',
  ),
  /* #92 Shopping List */
  shopping_empty: s(
    'Your shopping list is empty.',
    'آپ کی خریداری کی فہرست خالی ہے۔',
    'Aap ki khareedari ki fehrist khaali hai.',
  ),
  shopping_added: s(
    'Added “{name}”{qty} to your shopping list.',
    '“{name}”{qty} آپ کی خریداری کی فہرست میں شامل کر دیا گیا۔',
    '“{name}”{qty} aap ki khareedari ki fehrist mein shaamil kar diya gaya.',
  ),
  shopping_list: s(
    'On your shopping list: {list}',
    'آپ کی خریداری کی فہرست میں: {list}',
    'Aap ki khareedari ki fehrist mein: {list}',
  ),
  shopping_checked: s(
    'Checked off “{name}” from your shopping list.',
    '“{name}” آپ کی خریداری کی فہرست سے کاٹ دیا گیا۔',
    '“{name}” aap ki khareedari ki fehrist se kaat diya gaya.',
  ),
  shopping_not_found: s(
    'I could not find “{name}” on your shopping list. Nothing was checked off.',
    'مجھے آپ کی خریداری کی فہرست میں “{name}” نہیں ملا۔ کچھ کاٹا نہیں گیا۔',
    'Mujhe aap ki khareedari ki fehrist mein “{name}” nahi mila. Kuch kaata nahi gaya.',
  ),
  /* #94 Income Tracker — {amount}/{total} already carry their own
     currency via formatMoney (P1 fix): the strings must NOT hard-code
     "Rs", or a USD entry would be read back as rupees. */
  income_added: s(
    'Recorded income of {amount} from {source} on {date}.',
    '{date} کو {source} سے {amount} آمدنی درج کر لی گئی۔',
    '{date} ko {source} se {amount} aamdani darj kar li gayi.',
  ),
  income_invalid: s(
    'I need a positive amount and a source — for example, “add income 50000 salary”. Nothing was recorded.',
    'مجھے مثبت رقم اور ذریعہ چاہیے — مثلاً “add income 50000 salary”۔ کچھ درج نہیں کیا گیا۔',
    'Mujhe musbat raqam aur zariya chahiye — masalan “add income 50000 salary”. Kuch darj nahi kiya gaya.',
  ),
  income_month: s(
    'Your income in {month} is {total}.',
    '{month} میں آپ کی آمدنی {total} ہے۔',
    '{month} mein aap ki aamdani {total} hai.',
  ),
  income_none_month: s(
    'No income recorded in {month}.',
    '{month} میں کوئی آمدنی درج نہیں ہے۔',
    '{month} mein koi aamdani darj nahi hai.',
  ),
  /* #95 Habit Tracker */
  habit_added: s(
    'Habit “{name}” added. Mark it done each day to build your streak.',
    'عادت “{name}” شامل کر لی گئی۔ سلسلہ بنانے کے لیے ہر روز مکمل کریں۔',
    'Aadat “{name}” shaamil kar li gayi. Silsila banane ke liye har roz mukammal karein.',
  ),
  habit_done: s(
    'Well done — “{name}” is done for today. Current streak: {streak} day(s).',
    'شاباش — “{name}” آج کے لیے مکمل ہے۔ موجودہ سلسلہ: {streak} دن۔',
    'Shabash — “{name}” aaj ke liye mukammal hai. Maujooda silsila: {streak} din.',
  ),
  habit_already_done: s(
    '“{name}” is already done for today. Current streak: {streak} day(s).',
    '“{name}” آج کے لیے پہلے ہی مکمل ہے۔ موجودہ سلسلہ: {streak} دن۔',
    '“{name}” aaj ke liye pehle hi mukammal hai. Maujooda silsila: {streak} din.',
  ),
  habit_not_found: s(
    'I could not find a habit called “{name}”. Nothing was marked done.',
    'مجھے “{name}” نام کی کوئی عادت نہیں ملی۔ کچھ مکمل نہیں کیا گیا۔',
    'Mujhe “{name}” naam ki koi aadat nahi mili. Kuch mukammal nahi kiya gaya.',
  ),
  habits_empty: s(
    'You have no habits yet. Add one first — for example, “add habit walk”.',
    'آپ کی ابھی کوئی عادت نہیں ہے۔ پہلے ایک شامل کریں — مثلاً “add habit walk”۔',
    'Aap ki abhi koi aadat nahi hai. Pehle aik shaamil karein — masalan “add habit walk”.',
  ),
  habits_list: s(
    'Your habits: {list}',
    'آپ کی عادتیں: {list}',
    'Aap ki aadatein: {list}',
  ),
  /* #96 Reminder Manager (list / complete; adding stays create_reminder) */
  reminders_empty: s(
    'You have no reminders.',
    'آپ کی کوئی یاد دہانی نہیں ہے۔',
    'Aap ki koi yaad-dahani nahi hai.',
  ),
  reminders_list: s(
    'Your reminders: {list}',
    'آپ کی یاد دہانیاں: {list}',
    'Aap ki yaad-dahaniyan: {list}',
  ),
  reminder_done: s(
    'Reminder “{text}” marked done.',
    'یاد دہانی “{text}” مکمل کر دی گئی۔',
    'Yaad-dahani “{text}” mukammal kar di gayi.',
  ),
  reminder_not_found: s(
    'I could not find a reminder matching “{text}”. Nothing was marked done.',
    'مجھے “{text}” سے ملتی جلتی کوئی یاد دہانی نہیں ملی۔ کچھ مکمل نہیں کیا گیا۔',
    'Mujhe “{text}” se milti julti koi yaad-dahani nahi mili. Kuch mukammal nahi kiya gaya.',
  ),
  /* #97 Calendar Planner (local; voice reads it back) */
  calendar_empty_day: s(
    'Nothing planned on {date}.',
    '{date} کو کچھ منصوبہ نہیں ہے۔',
    '{date} ko kuch mansooba nahi hai.',
  ),
  calendar_day: s(
    'Planned on {date}: {list}',
    '{date} کو منصوبہ: {list}',
    '{date} ko mansooba: {list}',
  ),
  calendar_upcoming_empty: s(
    'Nothing planned in the next 7 days.',
    'اگلے 7 دنوں میں کچھ منصوبہ نہیں ہے۔',
    'Agle 7 dinon mein kuch mansooba nahi hai.',
  ),
  calendar_upcoming: s(
    'Coming up: {list}',
    'آنے والا منصوبہ: {list}',
    'Aane wala mansooba: {list}',
  ),
  /* #99 World Population Counter (published estimate, never live) */
  population: s(
    'The world population is an estimated 8.2 billion as of mid-2024, according to the United Nations World Population Prospects 2024. That is a published estimate, not a live count — it is expected to peak at around 10.3 billion in the mid-2080s.',
    'دنیا کی آبادی mid-2024 کے مطابق تقریباً 8.2 ارب ہے، اقوام متحدہ کی World Population Prospects 2024 کے مطابق۔ یہ شائع شدہ تخمینہ ہے، لائیو گنتی نہیں — توقع ہے کہ یہ mid-2080s میں تقریباً 10.3 ارب پر پہنچ کر رک جائے گی۔',
    'Duniya ki aabadi mid-2024 ke mutabiq taqreeban 8.2 arab hai, Aqwam-e-Muttahida ki World Population Prospects 2024 ke mutabiq. Yeh shaya shuda takhmeena hai, live ginti nahi — tawaqqo hai ke yeh mid-2080s mein taqreeban 10.3 arab par pahunch kar ruk jaye gi.',
  ),
  /* #100 Decision Maker */
  decision_picked: s(
    'I picked “{choice}” — a random choice between {options}. Every option had the same chance.',
    'میں نے “{choice}” چنا — {options} میں سے بے ترتیب انتخاب۔ ہر اختیار کا امکان برابر تھا۔',
    'Maine “{choice}” chuna — {options} mein se be-tarteeb intikhaab. Har ikhtiyaar ka imkaan baraabar tha.',
  ),
  decision_need_options: s(
    'Give me at least two options to choose between — for example, “choose between tea and coffee”.',
    'مجھے انتخاب کے لیے کم از کم دو اختیارات دیں — مثلاً “choose between tea and coffee”۔',
    'Mujhe intikhaab ke liye kam az kam do ikhtiyaaraat dein — masalan “choose between tea and coffee”.',
  ),
  /* Shared */
  gate_limit: s(
    'Your {feature} daily limit of {limit} on the Free plan is reached — each feature can be used {limit} times per day on Free. Upgrade to a paid plan or ask the admin to raise your limit, and try again tomorrow.',
    'آپ کی {feature} کی آج کی حد {limit} مکمل ہو چکی ہے — Free پلان پر ہر فیچر دن میں {limit} بار استعمال ہو سکتا ہے۔ پیڈ پلان لیں یا ایڈمن سے حد بڑھوائیں، اور کل پھر کوشش کریں۔',
    'Aap ki {feature} ki aaj ki hadd {limit} mukammal ho chuki hai — Free plan par har feature din mein {limit} baar istemal ho sakta hai. Paid plan lein ya admin se hadd barhwain, aur kal phir koshish karein.',
  ),
} as const;

export type S6StringKey = keyof typeof S6_STRINGS;

/** Fill {slots} in a string. Unknown slots are left as-is (never crash). */
export function fill(template: string, slots: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in slots ? String(slots[k]) : m));
}
