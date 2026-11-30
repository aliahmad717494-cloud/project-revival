// @ts-nocheck
/**
 * Tools §AG Stream 4 — voice reply strings (EN + Urdu script + Roman Urdu).
 *
 * The coordinator merges these into src/modules/command-engine/replies.ts.
 * New parser kinds (also added by the coordinator to parser.ts):
 *   open_tool, tool_password_generate, tool_random_number,
 *   tool_random_pick, tool_battery_level, tool_flashlight,
 *   tool_vibrate, tool_device_info.
 *
 * `{slot}` placeholders are filled by the action at run time. Nothing here
 * claims a value that was not measured.
 */

export type ToolReplyLang = 'en' | 'ur';
export type ToolReplyVariant = 'script' | 'roman';

export interface ToolReplyTemplates {
  en: string;
  /** Urdu script. */
  ur: string;
  /** Roman Urdu. */
  roman: string;
}

export const TOOLS_S4_STRINGS: Record<string, ToolReplyTemplates> = {
  open_tool: {
    en: 'Opening {tool} — you can use it on the screen.',
    ur: '{tool} کھول رہا ہوں — آپ اسے اسکرین پر استعمال کر سکتے ہیں۔',
    roman: '{tool} khol raha hoon — aap isay screen par istemal kar saktay hain.',
  },
  open_tool_unknown: {
    en: 'I do not have a tool called {tool}.',
    ur: 'میرے پاس {tool} نام کا کوئی ٹول نہیں ہے۔',
    roman: 'Meray paas {tool} naam ka koi tool nahi hai.',
  },
  tool_password_generate: {
    en: 'Your new password is {password}. It was generated on this device and was not sent anywhere.',
    ur: 'آپ کا نیا پاس ورڈ {password} ہے۔ یہ اسی ڈیوائس پر بنایا گیا ہے اور کہیں نہیں بھیجا گیا۔',
    roman: 'Aap ka naya password {password} hai. Yeh isi device par banaya gaya hai aur kahin nahi bheja gaya.',
  },
  tool_random_number: {
    en: 'Random number between {min} and {max}: {value}.',
    ur: '{min} اور {max} کے درمیان بے ترتیب نمبر: {value}۔',
    roman: '{min} aur {max} ke darmiyan be-tarteeb number: {value}.',
  },
  tool_random_pick: {
    en: 'I picked: {value}.',
    ur: 'میں نے چنا: {value}۔',
    roman: 'Main ne chuna: {value}.',
  },
  tool_random_pick_needs_options: {
    en: 'Tell me the options to pick from — for example, "pick between tea and coffee".',
    ur: 'مجھے بتائیں کن چیزوں میں سے چنوں — مثال کے طور پر "چائے اور کافی میں سے چنیں"۔',
    roman: 'Mujhe batayen kin cheezon mein se chunoon — misaal ke tor par "chai aur coffee mein se chunein".',
  },
  tool_battery_level: {
    en: 'Battery is at {value}%{charging}.',
    ur: 'بیٹری {value} فیصد ہے{charging}۔',
    roman: 'Battery {value} feesad hai{charging}.',
  },
  tool_battery_level_charging: {
    en: ', and charging',
    ur: '، اور چارج ہو رہی ہے',
    roman: ', aur charge ho rahi hai',
  },
  tool_battery_level_unavailable: {
    en: 'I cannot read the battery level on this browser — it does not expose the Battery API, so I will not guess.',
    ur: 'میں اس براؤزر پر بیٹری لیول نہیں پڑھ سکتا — یہ بیٹری API نہیں دیتا، اس لیے میں اندازہ نہیں لگاؤں گا۔',
    roman: 'Main is browser par battery level nahi parh sakta — yeh Battery API nahi deta, is liye main andaza nahi lagaoon ga.',
  },
  tool_flashlight_on: {
    en: 'Flashlight is on.',
    ur: 'ٹارچ آن ہو گئی ہے۔',
    roman: 'Torch on ho gayi hai.',
  },
  tool_flashlight_off: {
    en: 'Flashlight is off.',
    ur: 'ٹارچ بند ہو گئی ہے۔',
    roman: 'Torch band ho gayi hai.',
  },
  tool_flashlight_unavailable: {
    en: 'Flashlight needs the JSS Android app — the web browser has no torch, so I cannot turn it on here.',
    ur: 'ٹارچ کے لیے JSS اینڈرائیڈ ایپ چاہیے — ویب براؤزر میں ٹارچ نہیں ہوتی، اس لیے میں اسے یہاں آن نہیں کر سکتا۔',
    roman: 'Torch ke liye JSS Android app chahiye — web browser mein torch nahi hoti, is liye main isay yahan on nahi kar sakta.',
  },
  tool_vibrate: {
    en: 'Vibrating now.',
    ur: 'اب وائبریٹ ہو رہا ہے۔',
    roman: 'Ab vibrate ho raha hai.',
  },
  tool_vibrate_unavailable: {
    en: 'This device cannot vibrate from the browser, so there is nothing to test here.',
    ur: 'یہ ڈیوائس براؤزر سے وائبریٹ نہیں کر سکتی، اس لیے یہاں جانچنے کے لیے کچھ نہیں ہے۔',
    roman: 'Yeh device browser se vibrate nahi kar sakti, is liye yahan janchnay ke liye kuch nahi hai.',
  },
  tool_device_info: {
    en: 'Device info is open on the screen — {summary}.',
    ur: 'ڈیوائس کی معلومات اسکرین پر کھلی ہیں — {summary}۔',
    roman: 'Device ki maloomat screen par khuli hain — {summary}.',
  },
  tool_limit_reached: {
    en: 'Your daily limit for this tool on the Free plan is reached ({limit} uses per day).',
    ur: 'اس ٹول کی آپ کی روزانہ حد ختم ہو گئی ہے (فری پلان پر روزانہ {limit} بار)۔',
    roman: 'Is tool ki aap ki rozana had khatam ho gayi hai (Free plan par rozana {limit} baar).',
  },
};

/** Fill `{slot}` placeholders. Unknown slots are left as-is (never silently dropped). */
export function fillToolReply(template: string, slots: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in slots ? String(slots[key]) : match,
  );
}

/** Pick the template for a language/variant. Urdu script for variant 'script', Roman for 'roman', EN otherwise. */
export function toolReply(key: string, language: string, variant: ToolReplyVariant, slots: Record<string, string | number> = {}): string {
  const entry = TOOLS_S4_STRINGS[key];
  if (!entry) return key;
  const template = language === 'ur' ? (variant === 'roman' ? entry.roman : entry.ur) : entry.en;
  return fillToolReply(template, slots);
}
