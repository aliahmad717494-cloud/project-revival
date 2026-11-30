// @ts-nocheck
/**
 * Tools §AG Stream 3 — voice reply strings (#19–#43).
 *
 * COORDINATOR WIRING: merge into src/modules/command-engine/replies.ts
 * (or keep this module and import it from replies.ts — either way the
 * keys below are the source of truth for tool replies).
 *
 * Languages: `en` (English), `ur` (Urdu script), `roman` (Roman Urdu).
 * Placeholders are {0}, {1}, … filled by `fill()` in order.
 * No reply ever invents a value: the `need` lines ask for the missing
 * input, and the `unavailable` lines say why a tool cannot answer.
 */

import type { ToolS3Kind } from './tools-s3-intents';

export type ToolLang = 'en' | 'ur' | 'roman';

export function fill(template: string, values: Array<string | number>): string {
  let out = template;
  values.forEach((v, i) => {
    out = out.split(`{${i}}`).join(String(v));
  });
  return out;
}

export interface ToolReplySet {
  /** Spoken when the voice command is missing the numbers it needs. */
  need: Record<ToolLang, string>;
  /** Spoken with the computed result; placeholders per-kind (see actions). */
  result: Record<ToolLang, string>;
  /** Spoken when the tool honestly cannot do it (optional). */
  unavailable?: Record<ToolLang, string>;
}

export const TOOLS_S3_STRINGS: Record<ToolS3Kind, ToolReplySet> = {
  tool_bmi: {
    need: {
      en: 'For BMI I need your weight and height — say "BMI 70 kg 170 cm", or "BMI 70 kg 5 foot 6 inch".',
      ur: 'بی ایم آئی کے لیے وزن اور قد چاہیے — کہیں "BMI 70 kg 170 cm" یا "BMI 70 kg 5 foot 6 inch"۔',
      roman: 'BMI ke liye weight aur height chahiye — kahein "BMI 70 kg 170 cm" ya "BMI 70 kg 5 foot 6 inch".',
    },
    result: {
      en: 'Your BMI is {0} — {1}. A healthy weight for your height is {2} to {3} kg.',
      ur: 'آپ کا بی ایم آئی {0} ہے — {1}۔ آپ کے قد کے لیے صحت مند وزن {2} سے {3} کلو ہے۔',
      roman: 'Aap ka BMI {0} hai — {1}. Aap ki height ke liye healthy weight {2} se {3} kg hai.',
    },
  },
  tool_calorie: {
    need: {
      en: 'For daily calories I need weight, height and age — say "calorie 70 kg 170 cm 30 years male moderate".',
      ur: 'روزانہ کیلوریز کے لیے وزن، قد اور عمر چاہیے — کہیں "calorie 70 kg 170 cm 30 years male moderate"۔',
      roman: 'Rozana calories ke liye weight, height aur age chahiye — kahein "calorie 70 kg 170 cm 30 saal male moderate".',
    },
    result: {
      en: 'Your BMR is about {0} calories a day, and with {1} activity you need about {2} calories a day to maintain your weight. This is an estimate, not medical advice.',
      ur: 'آپ کا بی ایم آر تقریباً {0} کیلوریز روزانہ ہے، اور {1} سرگرمی کے ساتھ وزن برقرار رکھنے کے لیے تقریباً {2} کیلوریز روزانہ چاہییں۔ یہ اندازہ ہے، طبی مشورہ نہیں۔',
      roman: 'Aap ka BMR taqreeban {0} calories rozana hai, aur {1} activity ke saath weight barqarar rakhne ke liye taqreeban {2} calories rozana chahiyein. Yeh andaza hai, tibbi mashwara nahi.',
    },
  },
  tool_water: {
    need: {
      en: 'Say "water target 70 kg" for your daily target, "500 ml water" to log a drink, or "how much water today" for today’s total.',
      ur: 'روزانہ ہدف کے لیے کہیں "water target 70 kg"، پینے کا اندراج کے لیے "500 ml water"، یا آج کی مقدار کے لیے "how much water today"۔',
      roman: 'Rozana target ke liye kahein "water target 70 kg", peene ka indraj ke liye "500 ml water", ya aaj ki miqdar ke liye "how much water today".',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
  },
  tool_heart_rate: {
    need: {
      en: 'Heart rate needs a sensor to measure.',
      ur: 'دل کی دھڑکن ناپنے کے لیے سینسر چاہیے۔',
      roman: 'Heart rate naapne ke liye sensor chahiye.',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
    unavailable: {
      en: 'I cannot measure your heart rate — this device has no heart-rate sensor I can read, and I will not guess a number. If you have a smartwatch or fitness band, read it there.',
      ur: 'میں آپ کی دل کی دھڑکن نہیں ناپ سکتا — اس ڈیوائس میں کوئی ہارٹ ریٹ سینسر نہیں ہے جسے میں پڑھ سکوں، اور میں اندازے سے کوئی نمبر نہیں بتاؤں گا۔ اگر آپ کے پاس اسمارٹ واچ یا فٹنس بینڈ ہے تو وہاں سے دیکھیں۔',
      roman: 'Main aap ki heart rate nahi naap sakta — is device mein koi heart-rate sensor nahi hai jise main parh sakoon, aur main andaze se koi number nahi bataunga. Agar aap ke paas smartwatch ya fitness band hai to wahan se dekhein.',
    },
  },
  tool_workout: {
    need: {
      en: 'Say a workout like "workout 3 sets 12 push-ups 60 seconds rest" and I will work out the plan.',
      ur: 'ورک آؤٹ بتائیں جیسے "workout 3 sets 12 push-ups 60 seconds rest" اور میں منصوبہ بنا دوں گا۔',
      roman: 'Workout batayein jaise "workout 3 sets 12 push-ups 60 seconds rest" aur main plan bana dunga.',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
  },
  tool_exercise: {
    need: {
      en: 'Say how many you did, like "10 push-ups" or "20 squats", and I will count them.',
      ur: 'بتائیں کتنے کیے، جیسے "10 push-ups" یا "20 squats"، اور میں گن لوں گا۔',
      roman: 'Batayein kitne kiye, jaise "10 push-ups" ya "20 squats", aur main gin lunga.',
    },
    result: {
      en: 'Counted {0} {1}. Your total today is {2}.',
      ur: '{1} کے {0} گنے گئے۔ آج کا کل {2} ہے۔',
      roman: '{1} ke {0} gine gaye. Aaj ka total {2} hai.',
    },
  },
  tool_sleep: {
    need: {
      en: 'Say "slept 7 hours" to log last night, or "how much did I sleep" for the recent average.',
      ur: 'گزشتہ رات درج کرنے کے لیے کہیں "slept 7 hours"، یا حالیہ اوسط کے لیے "how much did I sleep"۔',
      roman: 'Guzishta raat darj karne ke liye kahein "slept 7 hours", ya haaliya average ke liye "how much did I sleep".',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
  },
  tool_pace: {
    need: {
      en: 'For pace I need distance and time — say "pace 5 km 25 minutes".',
      ur: 'پیس کے لیے فاصلہ اور وقت چاہیے — کہیں "pace 5 km 25 minutes"۔',
      roman: 'Pace ke liye fasla aur waqt chahiye — kahein "pace 5 km 25 minutes".',
    },
    result: {
      en: 'Your pace is {0} — that is {1} km per hour.',
      ur: 'آپ کی پیس {0} ہے — یعنی {1} کلومیٹر فی گھنٹہ۔',
      roman: 'Aap ki pace {0} hai — yani {1} kilometre fee ghanta.',
    },
  },
  tool_measurements: {
    need: {
      en: 'Say a measurement like "waist 80 cm" and I will note it down.',
      ur: 'پیمائش بتائیں جیسے "waist 80 cm" اور میں نوٹ کر لوں گا۔',
      roman: 'Pemaish batayein jaise "waist 80 cm" aur main note kar lunga.',
    },
    result: {
      en: 'Noted: {0} is {1} cm on {2}.',
      ur: 'نوٹ کر لیا: {2} کو {0}، {1} سینٹی میٹر ہے۔',
      roman: 'Note kar liya: {2} ko {0}, {1} cm hai.',
    },
  },
  tool_scientific: {
    need: {
      en: 'Say a calculation, like "calculate 12 times 8 plus 5" or "calculate sqrt 144".',
      ur: 'حساب بتائیں، جیسے "calculate 12 times 8 plus 5" یا "calculate sqrt 144"۔',
      roman: 'Hisaab batayein, jaise "calculate 12 times 8 plus 5" ya "calculate sqrt 144".',
    },
    result: {
      en: '{0} equals {1}.',
      ur: '{0} برابر {1} ہے۔',
      roman: '{0} barabar {1} hai.',
    },
  },
  tool_percentage: {
    need: {
      en: 'Say a percentage like "20 percent of 500", "what percent is 50 of 200", or "percent change from 100 to 120".',
      ur: 'فیصد بتائیں جیسے "20 percent of 500" یا "what percent is 50 of 200"۔',
      roman: 'Feesad batayein jaise "20 percent of 500" ya "what percent is 50 of 200".',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
  },
  tool_emi: {
    need: {
      en: 'For EMI I need the loan amount, annual rate and months — say "EMI 500000 12 percent 24 months".',
      ur: 'ای ایم آئی کے لیے قرض کی رقم، سالانہ شرح اور مہینے چاہییں — کہیں "EMI 500000 12 percent 24 months"۔',
      roman: 'EMI ke liye loan ki raqam, saalana rate aur mahine chahiyein — kahein "EMI 500000 12 percent 24 months".',
    },
    result: {
      en: 'Your monthly EMI is {0}. Total payment {1}, total interest {2}, over {3} months.',
      ur: 'آپ کی ماہانہ ای ایم آئی {0} ہے۔ کل ادائیگی {1}، کل سود {2}، {3} مہینوں میں۔',
      roman: 'Aap ki mahana EMI {0} hai. Kul adaigi {1}, kul sood {2}, {3} mahinon mein.',
    },
  },
  tool_interest: {
    need: {
      en: 'For interest I need the amount, annual rate and years — say "simple interest 100000 10 percent 2 years" or "compound interest 100000 10 percent 2 years".',
      ur: 'سود کے لیے رقم، سالانہ شرح اور سال چاہییں — کہیں "simple interest 100000 10 percent 2 years"۔',
      roman: 'Interest ke liye raqam, saalana rate aur saal chahiyein — kahein "simple interest 100000 10 percent 2 years".',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
  },
  tool_profit_loss: {
    need: {
      en: 'For profit and loss I need the cost price and selling price — say "profit cost 100 selling 150".',
      ur: 'نفع نقصان کے لیے قیمت خرید اور قیمت فروخت چاہییں — کہیں "profit cost 100 selling 150"۔',
      roman: 'Nafa nuqsan ke liye qeemat khareed aur qeemat farokht chahiyein — kahein "profit cost 100 selling 150".',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
  },
  tool_gst: {
    need: {
      en: 'For GST I need the amount and the rate — say "GST add 1000 18 percent" or "GST remove 1180 18 percent".',
      ur: 'جی ایس ٹی کے لیے رقم اور شرح چاہیے — کہیں "GST add 1000 18 percent" یا "GST remove 1180 18 percent"۔',
      roman: 'GST ke liye raqam aur rate chahiye — kahein "GST add 1000 18 percent" ya "GST remove 1180 18 percent".',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
  },
  tool_tax: {
    need: {
      en: 'For income tax I need your annual taxable income — say "income tax 1200000". Tax is worked out from the slabs the admin entered.',
      ur: 'انکم ٹیکس کے لیے سالانہ قابل ٹیکس آمدنی چاہیے — کہیں "income tax 1200000"۔ ٹیکس ایڈمن کے درج کردہ سلیبز سے نکالا جاتا ہے۔',
      roman: 'Income tax ke liye saalana taxable income chahiye — kahein "income tax 1200000". Tax admin ke darj kardah slabs se nikala jata hai.',
    },
    result: {
      en: '{0}',
      ur: '{0}',
      roman: '{0}',
    },
    unavailable: {
      en: 'No tax slabs are stored yet. Tax slabs are entered by the admin with their FBR source. No FBR slab is assumed, so no tax figure is guessed.',
      ur: 'ابھی کوئی ٹیکس سلیب محفوظ نہیں ہے۔ ٹیکس سلیب صرف ایڈمن درج کرتا ہے — ایڈمن انہیں ایڈمن پینل سے اپنے ایف بی آر ماخذ کے ساتھ شامل کرتا ہے۔ کوئی سلیب فرض نہیں کی جاتی، اس لیے ٹیکس کا کوئی اندازہ نہیں لگایا جاتا۔',
      roman: 'Abhi koi tax slab save nahi hai. Tax slab sirf admin darj karta hai — admin unhein apne FBR source ke saath shamil karta hai. Koi slab farz nahi ki jati, is liye tax ka koi andaza nahi lagaya jata.',
    },
  },
  tool_split_bill: {
    need: {
      en: 'To split a bill I need the total and how many people — say "split bill 3000 4 people".',
      ur: 'بل تقسیم کرنے کے لیے کل رقم اور افراد کی تعداد چاہیے — کہیں "split bill 3000 4 people"۔',
      roman: 'Bill taqseem karne ke liye kul raqam aur afraad ki tadad chahiye — kahein "split bill 3000 4 people".',
    },
    result: {
      en: '{0} people share {1} — {2} each{3}.',
      ur: '{0} افراد {1} بانٹیں گے — فی کس {2}{3}۔',
      roman: '{0} afraad {1} bantein ge — fee shakhs {2}{3}.',
    },
  },
  tool_unit_price: {
    need: {
      en: 'For unit price I need the price and the quantity — say "unit price 500 for 2 kg".',
      ur: 'فی یونٹ قیمت کے لیے قیمت اور مقدار چاہیے — کہیں "unit price 500 for 2 kg"۔',
      roman: 'Fee unit qeemat ke liye qeemat aur miqdar chahiye — kahein "unit price 500 for 2 kg".',
    },
    result: {
      en: 'That is {0} per {1}.',
      ur: 'یہ فی {1}، {0} ہے۔',
      roman: 'Yeh fee {1}, {0} hai.',
    },
  },
  tool_discount: {
    need: {
      en: 'For a discount I need the price and the discount percent — say "discount 1000 20 percent".',
      ur: 'رعایت کے لیے قیمت اور رعایت کی فیصد چاہیے — کہیں "discount 1000 20 percent"۔',
      roman: 'Discount ke liye qeemat aur discount feesad chahiye — kahein "discount 1000 20 percent".',
    },
    result: {
      en: 'After {0}% off, you pay {1} — you save {2}.',
      ur: '{0}٪ رعایت کے بعد آپ {1} ادا کریں گے — آپ کی بچت {2} ہے۔',
      roman: '{0}% discount ke baad aap {1} ada karein ge — aap ki bachat {2} hai.',
    },
  },
  tool_convert_length: {
    need: {
      en: 'Say a length to convert, like "convert 5 km to miles" or "10 feet to cm".',
      ur: 'لمبائی بتائیں جیسے "convert 5 km to miles" یا "10 feet to cm"۔',
      roman: 'Lambai batayein jaise "convert 5 km to miles" ya "10 feet to cm".',
    },
    result: {
      en: '{0} {1} equals {2} {3}.',
      ur: '{0} {1} برابر {2} {3} ہے۔',
      roman: '{0} {1} barabar {2} {3} hai.',
    },
  },
  tool_convert_weight: {
    need: {
      en: 'Say a weight to convert, like "convert 5 kg to pounds".',
      ur: 'وزن بتائیں جیسے "convert 5 kg to pounds"۔',
      roman: 'Wazan batayein jaise "convert 5 kg to pounds".',
    },
    result: {
      en: '{0} {1} equals {2} {3}.',
      ur: '{0} {1} برابر {2} {3} ہے۔',
      roman: '{0} {1} barabar {2} {3} hai.',
    },
  },
  tool_convert_temperature: {
    need: {
      en: 'Say a temperature to convert, like "convert 30 celsius to fahrenheit".',
      ur: 'درجہ حرارت بتائیں جیسے "convert 30 celsius to fahrenheit"۔',
      roman: 'Darja hararat batayein jaise "convert 30 celsius to fahrenheit".',
    },
    result: {
      en: '{0} {1} equals {2} {3}.',
      ur: '{0} {1} برابر {2} {3} ہے۔',
      roman: '{0} {1} barabar {2} {3} hai.',
    },
  },
  tool_convert_speed: {
    need: {
      en: 'Say a speed to convert, like "convert 100 kmh to mph".',
      ur: 'رفتار بتائیں جیسے "convert 100 kmh to mph"۔',
      roman: 'Raftar batayein jaise "convert 100 kmh to mph".',
    },
    result: {
      en: '{0} {1} equals {2} {3}.',
      ur: '{0} {1} برابر {2} {3} ہے۔',
      roman: '{0} {1} barabar {2} {3} hai.',
    },
  },
  tool_convert_area: {
    need: {
      en: 'Say an area to convert, like "convert 1 kanal to marla" or "convert 1 acre to square metres".',
      ur: 'رقبہ بتائیں جیسے "convert 1 kanal to marla" یا "convert 1 acre to square metres"۔',
      roman: 'Raqba batayein jaise "convert 1 kanal to marla" ya "convert 1 acre to square metres".',
    },
    result: {
      en: '{0} {1} equals {2} {3}.',
      ur: '{0} {1} برابر {2} {3} ہے۔',
      roman: '{0} {1} barabar {2} {3} hai.',
    },
  },
  tool_convert_volume: {
    need: {
      en: 'Say a volume to convert, like "convert 5 litres to gallons".',
      ur: 'حجم بتائیں جیسے "convert 5 litres to gallons"۔',
      roman: 'Hajm batayein jaise "convert 5 litres to gallons".',
    },
    result: {
      en: '{0} {1} equals {2} {3}.',
      ur: '{0} {1} برابر {2} {3} ہے۔',
      roman: '{0} {1} barabar {2} {3} hai.',
    },
  },
  tool_currency: {
    need: {
      en: 'Say an amount to convert, like "convert 100 dollars to rupees" or "100 USD to PKR".',
      ur: 'رقم بتائیں جیسے "convert 100 dollars to rupees" یا "100 USD to PKR"۔',
      roman: 'Raqam batayein jaise "convert 100 dollars to rupees" ya "100 USD to PKR".',
    },
    result: {
      en: '{0} {1} equals {2} {3} (live rate {4}, {5}, {6}).',
      ur: '{0} {1} برابر {2} {3} ہے (براہ راست ریٹ {4}، {5}، {6})۔',
      roman: '{0} {1} barabar {2} {3} hai (live rate {4}, {5}, {6}).',
    },
    unavailable: {
      en: 'The live currency rate is unavailable right now — I will not guess a rate. Try again in a little while.',
      ur: 'براہ راست کرنسی ریٹ ابھی دستیاب نہیں ہے — میں اندازے سے کوئی ریٹ نہیں بتاؤں گا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
      roman: 'Live currency rate abhi dastiyab nahi hai — main andaze se koi rate nahi bataunga. Thodi der baad dobara koshish karein.',
    },
  },
};

/** Pick the reply language from an action context (en, or ur script/roman). */
export function toolLang(language: string, variant: string): ToolLang {
  if (language === 'en') return 'en';
  return variant === 'roman' ? 'roman' : 'ur';
}
