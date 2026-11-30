// @ts-nocheck
/**
 * Tools §AG Stream 4 — voice intent patterns (EN + Urdu script + Roman Urdu).
 *
 * The coordinator wires these into src/modules/command-engine/parser.ts
 * (and adds the matching kinds to the ParsedCommand union). Patterns are
 * plain substring lists — the parser matches them the same way it matches
 * the existing S6 pattern tables. Nothing here executes anything; it only
 * describes what the user can say.
 *
 * New parser kinds:
 *   open_tool { tool: string } — "open QR scanner", "open sound meter", …
 *   tool_password_generate { length?: number }
 *   tool_random_number { min?: number; max?: number }
 *   tool_random_pick { options?: string[] }
 *   tool_battery_level
 *   tool_flashlight { on: boolean }
 *   tool_vibrate
 *   tool_device_info
 */

export interface ToolIntentPattern {
  kind: string;
  /** Substrings (lower-cased by the parser before matching). */
  patterns: { en: string[]; ur: string[]; roman: string[] };
  /** For open_tool: which tool key this pattern opens. */
  tool?: string;
}

export const TOOLS_S4_INTENTS: ToolIntentPattern[] = [
  {
    kind: 'open_tool',
    tool: 'qr_scanner',
    patterns: {
      en: ['open qr scanner', 'scan qr code', 'scan a qr code', 'qr scanner'],
      ur: ['کیو آر اسکینر کھولیں', 'کیو آر کوڈ اسکین کریں'],
      roman: ['qr scanner kholein', 'qr code scan karein', 'qr scan karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'qr_generator',
    patterns: {
      en: ['open qr generator', 'generate qr code', 'make a qr code', 'create qr code', 'qr generator'],
      ur: ['کیو آر جنریٹر کھولیں', 'کیو آر کوڈ بنائیں'],
      roman: ['qr generator kholein', 'qr code banayen', 'qr code banao'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'sound_level',
    patterns: {
      en: ['open sound meter', 'sound level meter', 'how loud is it', 'measure sound', 'check noise level'],
      ur: ['ساؤنڈ میٹر کھولیں', 'آواز کی سطح ناپیں'],
      roman: ['sound meter kholein', 'awaz ki satah naapein', 'kitna shor hai'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'voice_recorder',
    patterns: {
      en: ['open voice recorder', 'start recording', 'record my voice'],
      ur: ['وائس ریکارڈر کھولیں', 'آواز ریکارڈ کریں'],
      roman: ['voice recorder kholein', 'awaz record karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'tts',
    patterns: {
      en: ['open text to speech', 'text to speech'],
      ur: ['ٹیکسٹ ٹو اسپیچ کھولیں'],
      roman: ['text to speech kholein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'stt',
    patterns: {
      en: ['open speech to text', 'speech to text'],
      ur: ['اسپیچ ٹو ٹیکسٹ کھولیں'],
      roman: ['speech to text kholein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'notes',
    patterns: {
      en: ['open notes', 'open my notes', 'show my notes', 'quick memo'],
      ur: ['نوٹس کھولیں', 'میرے نوٹس دکھائیں'],
      roman: ['notes kholein', 'meray notes dikhayen'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'document_scanner',
    patterns: {
      en: ['open document scanner', 'scan a document', 'scan document'],
      ur: ['ڈاکومنٹ اسکینر کھولیں', 'دستاویز اسکین کریں'],
      roman: ['document scanner kholein', 'dastavez scan karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'image_compressor',
    patterns: {
      en: ['open image compressor', 'compress image', 'compress an image', 'make image smaller'],
      ur: ['امیج کمپریسر کھولیں', 'تصویر چھوٹی کریں'],
      roman: ['image compressor kholein', 'tasveer chhoti karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'file_size_converter',
    patterns: {
      en: ['open file size converter', 'file size converter', 'convert file size'],
      ur: ['فائل سائز کنورٹر کھولیں'],
      roman: ['file size converter kholein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'wifi_qr',
    patterns: {
      en: ['open wifi qr', 'wifi qr code', 'share wifi', 'wifi password qr'],
      ur: ['وائی فائی کیو آر کھولیں', 'وائی فائی شیئر کریں'],
      roman: ['wifi qr kholein', 'wifi share karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'speed_test',
    patterns: {
      en: ['open speed test', 'test internet speed', 'check internet speed', 'how fast is my internet'],
      ur: ['اسپیڈ ٹیسٹ کھولیں', 'انٹرنیٹ کی رفتار چیک کریں'],
      roman: ['speed test kholein', 'internet ki raftar check karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'battery_health',
    patterns: {
      en: ['check battery health', 'battery health'],
      ur: ['بیٹری کی صحت چیک کریں'],
      roman: ['battery ki sehat check karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'storage_analyzer',
    patterns: {
      en: ['check storage', 'storage analyzer', 'how much storage is used'],
      ur: ['اسٹوریج چیک کریں'],
      roman: ['storage check karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'ram_monitor',
    patterns: {
      en: ['check ram', 'ram usage', 'how much ram is used'],
      ur: ['ریم چیک کریں'],
      roman: ['ram check karein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'magnifier',
    patterns: {
      en: ['open magnifier', 'magnify screen', 'zoom in'],
      ur: ['میگنیفائر کھولیں'],
      roman: ['magnifier kholein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'color_picker',
    patterns: {
      en: ['open color picker', 'pick a color', 'colour picker'],
      ur: ['کلر پکر کھولیں', 'رنگ چنیں'],
      roman: ['color picker kholein', 'rang chunein'],
    },
  },
  {
    kind: 'open_tool',
    tool: 'brightness',
    patterns: {
      en: ['check brightness', 'brightness tester', 'screen brightness'],
      ur: ['برائٹنس چیک کریں'],
      roman: ['brightness check karein'],
    },
  },
  {
    kind: 'tool_password_generate',
    patterns: {
      en: ['generate a password', 'generate password', 'make a password', 'new password'],
      ur: ['پاس ورڈ بنائیں', 'نیا پاس ورڈ بنائیں'],
      roman: ['password banayen', 'naya password banayen'],
    },
  },
  {
    kind: 'tool_random_number',
    patterns: {
      en: ['random number', 'give me a random number', 'pick a random number'],
      ur: ['بے ترتیب نمبر دیں', 'رینڈم نمبر'],
      roman: ['be tarteeb number dein', 'random number dein'],
    },
  },
  {
    kind: 'tool_random_pick',
    patterns: {
      en: ['pick between', 'choose between', 'pick one', 'random pick'],
      ur: ['ان میں سے چنیں', 'ایک چنیں'],
      roman: ['in mein se chunein', 'aik chunein'],
    },
  },
  {
    kind: 'tool_battery_level',
    patterns: {
      en: ['battery level', 'how much battery', 'battery percentage', 'what is my battery'],
      ur: ['بیٹری کتنی ہے', 'بیٹری لیول'],
      roman: ['battery kitni hai', 'battery level'],
    },
  },
  {
    kind: 'tool_flashlight',
    patterns: {
      en: ['turn on flashlight', 'turn on the torch', 'flashlight on', 'torch on'],
      ur: ['ٹارچ آن کریں'],
      roman: ['torch on karein', 'flashlight on karein'],
    },
  },
  {
    // Same kind as the "on" entry above — the parser must set on:false for these patterns.
    kind: 'tool_flashlight',
    patterns: {
      en: ['turn off flashlight', 'turn off the torch', 'flashlight off', 'torch off'],
      ur: ['ٹارچ بند کریں'],
      roman: ['torch band karein', 'flashlight band karein'],
    },
  },
  {
    kind: 'tool_vibrate',
    patterns: {
      en: ['vibrate', 'test vibration', 'vibrate my phone'],
      ur: ['وائبریٹ کریں', 'وائبریشن ٹیسٹ کریں'],
      roman: ['vibrate karein', 'vibration test karein'],
    },
  },
  {
    kind: 'tool_device_info',
    patterns: {
      en: ['device information', 'show device info', 'about this device', 'my device info'],
      ur: ['ڈیوائس کی معلومات دکھائیں'],
      roman: ['device ki maloomat dikhayen'],
    },
  },
];

/** All tool keys openable by voice (open_tool). */
export const VOICE_OPENABLE_TOOLS: string[] = TOOLS_S4_INTENTS.filter((i) => i.kind === 'open_tool' && i.tool).map((i) => i.tool as string);
