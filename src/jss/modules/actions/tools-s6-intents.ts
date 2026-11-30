// @ts-nocheck
/**
 * Tools §AG Stream 6 — voice intent patterns for the Daily life &
 * productivity tools (#91–100). DATA for the coordinator to wire
 * into src/modules/command-engine/parser.ts (and the ParsedCommand
 * union there); this file changes no shared file itself.
 *
 * Shape: one entry per new parser kind. `patterns` are regex SOURCE
 * strings (no slashes, no flags) compiled with the `i` flag, in the
 * same contract as src/modules/command-engine/language-patterns.ts:
 * named capture groups carry the slots, one name per slot, at most
 * once per pattern. Urdu-script tokens end with SCRIPT_END (never
 * `\b` — it cannot match after an Arabic-script letter).
 *
 * New parser kinds (coordinator adds to the ParsedCommand union):
 *   list_todos | complete_todo {title} | clear_todos
 *   add_shopping_item {name, qty?} | list_shopping | check_shopping_item {name}
 *   add_income {amount, source?} | list_income {month?}
 *   add_habit {name} | complete_habit {name} | list_habits
 *   list_reminders | complete_reminder {text}
 *   list_calendar {dateText?}
 *   get_population
 *   decide {optionsText}
 *
 * Deliberately NOT re-parsed here (existing kinds, unchanged):
 * "add task" → create_task (TXS), "remind me" → create_reminder,
 * "add calendar event" → create_calendar_event (TXS). The local
 * to-do / calendar lists are panel-first; voice lists, completes
 * and reads them back.
 */
import { SCRIPT_END } from '../command-engine/language-patterns';

export interface S6IntentPatterns {
  kind: string;
  patterns: { en: string[]; ur: string[]; roman: string[] };
}

const S = SCRIPT_END;

export const TOOLS_S6_INTENTS: S6IntentPatterns[] = [
  {
    kind: 'list_todos',
    patterns: {
      en: [
        String.raw`(?:list|show|read)(?: me)?(?: my)? (?:to-?dos?|tasks|to-?do list)\b`,
        String.raw`what(?:'s| is) on my (?:to-?do|task) list\b`,
        String.raw`show my (?:to-?dos?|tasks)\b`,
      ],
      ur: [
        String.raw`میرے کاموں کی فہرست (?:دکھاؤ|بتاؤ|سناؤ)${S}`,
        String.raw`میرے کام (?:دکھاؤ|بتاؤ)${S}`,
        String.raw`کرنے والے کام (?:دکھاؤ|بتاؤ)${S}`,
      ],
      roman: [
        String.raw`(?:mere|meri) (?:kaam|todo|task)(?:on| ki fehrist)? (?:dikhao|batao)\b`,
        String.raw`todo list (?:dikhao|batao)\b`,
        String.raw`mere kaam (?:dikhao|batao)\b`,
      ],
    },
  },
  {
    kind: 'complete_todo',
    patterns: {
      en: [
        String.raw`(?:complete|finish|mark|tick off)(?: the)? (?:task|to-?do) (?<title>.+?)\s*$`,
        String.raw`mark (?<title>.+?) (?:as )?(?:done|complete|finished)\b`,
        String.raw`tick off (?<title>.+?)\s*$`,
      ],
      ur: [
        String.raw`(?<title>.+?) (?:مکمل کر دو|مکمل کرو|ختم کر دو)${S}`,
        String.raw`کام (?<title>.+?) مکمل(?: کر دو| کرو)${S}`,
      ],
      roman: [
        String.raw`(?<title>.+?) (?:mukammal|khatam) kar (?:do|diya)\b`,
        String.raw`task (?<title>.+?) (?:mukammal|done) kar (?:do|diya)\b`,
      ],
    },
  },
  {
    kind: 'clear_todos',
    patterns: {
      en: [
        String.raw`clear (?:completed|done|finished) (?:to-?dos?|tasks)\b`,
        String.raw`remove (?:completed|done) (?:to-?dos?|tasks)\b`,
      ],
      ur: [
        String.raw`مکمل (?:کام|کاموں) (?:کو )?(?:صاف کر دو|ہٹا دو)${S}`,
      ],
      roman: [
        String.raw`mukammal (?:kaam|tasks) (?:saaf|hata) kar (?:do|diya)\b`,
      ],
    },
  },
  {
    kind: 'add_shopping_item',
    patterns: {
      en: [
        String.raw`add (?<qty>\d+)\s+(?<name>.+?) to (?:my )?shopping list\b`,
        String.raw`add (?<name>.+?) to (?:my )?shopping list\b`,
        String.raw`add (?<name>.+?) to (?:the )?shopping\b`,
      ],
      ur: [
        String.raw`خریداری کی فہرست میں (?<name>.+?) شامل کر (?:دو|دیں)${S}`,
        String.raw`(?<name>.+?) خریداری کی فہرست میں شامل کر (?:دو|دیں)${S}`,
      ],
      roman: [
        String.raw`shopping (?:list|fehrist) mein (?<name>.+?) (?:shaamil|add) kar (?:do|diya)\b`,
        String.raw`(?<name>.+?) shopping list mein (?:shaamil|add) kar (?:do|diya)\b`,
      ],
    },
  },
  {
    kind: 'list_shopping',
    patterns: {
      en: [
        String.raw`(?:list|show|read)(?: me)?(?: my)? shopping list\b`,
        String.raw`what(?:'s| is) on (?:my )?shopping list\b`,
        String.raw`show (?:my )?shopping\b`,
      ],
      ur: [
        String.raw`خریداری کی فہرست (?:دکھاؤ|بتاؤ|سناؤ)${S}`,
        String.raw`کیا خریدنا ہے(?: بتاؤ| دکھاؤ)${S}`,
      ],
      roman: [
        String.raw`shopping (?:list|fehrist) (?:dikhao|batao)\b`,
        String.raw`kya khareedna hai (?:batao|dikhao)\b`,
      ],
    },
  },
  {
    kind: 'check_shopping_item',
    patterns: {
      en: [
        String.raw`(?:check off|bought|got) (?<name>.+?)(?: from (?:my )?shopping list)?\s*$`,
        String.raw`mark (?<name>.+?) (?:as )?(?:bought|done)(?: from (?:my )?shopping list)?\b`,
      ],
      ur: [
        String.raw`(?<name>.+?) خرید لیا${S}`,
        String.raw`خریداری کی فہرست سے (?<name>.+?) کاٹ (?:دو|دیں)${S}`,
      ],
      roman: [
        String.raw`(?<name>.+?) khareed liya\b`,
        String.raw`shopping list se (?<name>.+?) kaat (?:do|diya)\b`,
      ],
    },
  },
  {
    kind: 'add_income',
    patterns: {
      en: [
        String.raw`(?:add|record) income (?<amount>[\d,]+(?:\.\d{1,2})?)(?: (?:from )?(?<source>.+?))?\s*$`,
        String.raw`i (?:earned|made|got) (?<amount>[\d,]+(?:\.\d{1,2})?)(?: (?:from )?(?<source>.+?))?\s*$`,
      ],
      ur: [
        String.raw`آمدنی (?<amount>[\d,]+(?:\.\d{1,2})?)(?: (?<source>.+?))? (?:درج کر (?:دو|دیں)|شامل کر (?:دو|دیں))${S}`,
        String.raw`(?<amount>[\d,]+(?:\.\d{1,2})?) روپے آمدنی (?:درج کر (?:دو|دیں)|شامل کر (?:دو|دیں))${S}`,
      ],
      roman: [
        String.raw`aamdani (?<amount>[\d,]+(?:\.\d{1,2})?)(?: (?<source>.+?))? (?:darj|shaamil) kar (?:do|diya)\b`,
        String.raw`income (?<amount>[\d,]+(?:\.\d{1,2})?)(?: (?<source>.+?))? (?:add|darj) kar (?:do|diya)\b`,
      ],
    },
  },
  {
    kind: 'list_income',
    patterns: {
      en: [
        String.raw`(?:how much (?:did i earn|income)|my income|show (?:my )?income)(?: in (?<month>[a-z]+ \d{4}|\d{4}-\d{2}))?(?: this month)?\b`,
        String.raw`income (?:in|for) (?<month>[a-z]+ \d{4}|\d{4}-\d{2})\b`,
        String.raw`show (?:my )?income\b`,
      ],
      ur: [
        String.raw`میری آمدنی (?:بتاؤ|دکھاؤ)(?: (?<month>.+?) میں)?${S}`,
        String.raw`(?<month>.+?) میں میری آمدنی (?:کتنی ہے|بتاؤ)${S}`,
      ],
      roman: [
        String.raw`meri aamdani (?:batao|dikhao)\b`,
        String.raw`is mahine ki aamdani (?:kitni hai|batao)\b`,
      ],
    },
  },
  {
    kind: 'add_habit',
    patterns: {
      en: [
        String.raw`add habit (?<name>.+?)\s*$`,
        String.raw`(?:start|track)(?: a)? habit (?<name>.+?)\s*$`,
      ],
      ur: [
        String.raw`عادت (?<name>.+?) شامل کر (?:دو|دیں)${S}`,
      ],
      roman: [
        String.raw`aadat (?<name>.+?) (?:shaamil|add) kar (?:do|diya)\b`,
        String.raw`habit (?<name>.+?) (?:shaamil|add) kar (?:do|diya)\b`,
      ],
    },
  },
  {
    kind: 'complete_habit',
    patterns: {
      en: [
        String.raw`(?:did|done|completed?) (?:my )?habit (?<name>.+?)\s*$`,
        String.raw`mark habit (?<name>.+?) (?:as )?(?:done|complete)\b`,
        String.raw`i did (?<name>.+?) today\b`,
      ],
      ur: [
        String.raw`عادت (?<name>.+?) (?:آج )?(?:مکمل کر لی|کر لی)${S}`,
        String.raw`میں نے آج (?<name>.+?) (?:کر لیا|کیا)${S}`,
      ],
      roman: [
        String.raw`aadat (?<name>.+?) (?:aaj )?(?:mukammal|kar li)\b`,
        String.raw`maine aaj (?<name>.+?) (?:kar liya|kiya)\b`,
      ],
    },
  },
  {
    kind: 'list_habits',
    patterns: {
      en: [
        String.raw`(?:list|show)(?: me)?(?: my)? habits\b`,
        String.raw`show (?:my )?habit streaks?\b`,
        String.raw`what(?:'s| is) my (?:habit )?streak\b`,
      ],
      ur: [
        String.raw`میری عادتیں (?:دکھاؤ|بتاؤ)${S}`,
        String.raw`عادتوں کا سلسلہ (?:بتاؤ|دکھاؤ)${S}`,
      ],
      roman: [
        String.raw`meri (?:aadatein|habits) (?:dikhao|batao)\b`,
        String.raw`aadat ka silsila (?:batao|dikhao)\b`,
      ],
    },
  },
  {
    kind: 'list_reminders',
    patterns: {
      en: [
        String.raw`(?:list|show|read)(?: me)?(?: my)? reminders\b`,
        String.raw`what (?:are )?my reminders\b`,
      ],
      ur: [
        String.raw`میری یاد دہانیاں (?:دکھاؤ|بتاؤ|سناؤ)${S}`,
      ],
      roman: [
        String.raw`meri yaad-?dahaniyan (?:dikhao|batao)\b`,
      ],
    },
  },
  {
    kind: 'complete_reminder',
    patterns: {
      en: [
        String.raw`(?:complete|mark|tick off)(?: the)? reminder (?<text>.+?)\s*$`,
        String.raw`reminder (?<text>.+?) (?:is )?(?:done|complete)\b`,
      ],
      ur: [
        String.raw`یاد دہانی (?<text>.+?) مکمل کر (?:دو|دیں)${S}`,
      ],
      roman: [
        String.raw`yaad-?dahani (?<text>.+?) (?:mukammal|done) kar (?:do|diya)\b`,
      ],
    },
  },
  {
    kind: 'list_calendar',
    patterns: {
      en: [
        String.raw`what(?:'s| is) on my calendar(?: (?<dateText>today|tomorrow))?\b`,
        String.raw`what(?:'s| is) planned(?: (?<dateText>today|tomorrow))?\b`,
        String.raw`what do i have (?:on )?(?<dateText>today|tomorrow)\b`,
        String.raw`show (?:my )?(?:plans|calendar)(?: for (?<dateText>today|tomorrow))?\b`,
      ],
      ur: [
        String.raw`آج (?:کیا منصوبہ ہے|میرے منصوبے کیا ہیں)${S}`,
        String.raw`کل (?:کیا منصوبہ ہے|میرے منصوبے کیا ہیں)${S}`,
        String.raw`میرا کیلنڈر (?:دکھاؤ|بتاؤ)${S}`,
      ],
      roman: [
        String.raw`aaj (?:kya mansooba hai|mere mansoobe kya hain)\b`,
        String.raw`kal (?:kya mansooba hai|mere mansoobe kya hain)\b`,
        String.raw`mera calendar (?:dikhao|batao)\b`,
      ],
    },
  },
  {
    kind: 'get_population',
    patterns: {
      en: [
        String.raw`what(?:'s| is) the (?:world )?population\b`,
        String.raw`how many people (?:are there )?(?:in the world|on earth)\b`,
        String.raw`(?:world )?population (?:count|number|figure)\b`,
      ],
      ur: [
        String.raw`دنیا کی آبادی (?:کتنی ہے|بتاؤ)${S}`,
        String.raw`دنیا میں کتنے لوگ ہیں${S}`,
      ],
      roman: [
        String.raw`duniya ki aabadi (?:kitni hai|batao)\b`,
        String.raw`duniya mein kitne log hain\b`,
      ],
    },
  },
  {
    kind: 'decide',
    patterns: {
      en: [
        String.raw`choose between (?<optionsText>.+?)\s*$`,
        String.raw`pick (?:one )?(?:between|from) (?<optionsText>.+?)\s*$`,
        String.raw`should i (?<optionsText>.+? or .+?)\s*$`,
      ],
      ur: [
        String.raw`(?<optionsText>.+?) میں سے (?:ایک )?(?:چن لو|منتخب کر لو|چنو)${S}`,
        String.raw`(?<optionsText>.+? یا .+?) (?:میں سے کیا کروں|چنوں)${S}`,
      ],
      roman: [
        String.raw`(?<optionsText>.+?) mein se (?:ek )?(?:chun lo|chuno|select karo)\b`,
        String.raw`(?<optionsText>.+? یا .+?) (?:mein se kya karun|chun lo)\b`,
      ],
    },
  },
];
