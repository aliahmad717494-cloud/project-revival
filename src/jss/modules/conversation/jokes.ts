// @ts-nocheck
/**
 * Clean jokes (§AM Stream S1, HUMANIZE).
 *
 * A small set of clean, funny jokes in English, Roman Urdu and Urdu
 * script. Nothing vulgar, nothing at anyone's expense, nothing that
 * invents a fact — just wordplay and everyday tech humour. Picked
 * through the shared rotation in humanize.ts, so the same joke never
 * repeats twice in a row.
 */

export type JokeLanguage = 'en' | 'roman' | 'ur';

export const JOKES: Record<JokeLanguage, readonly string[]> = {
  en: [
    'Why did the phone go to therapy? Too many unresolved calls.',
    'Why do programmers prefer dark mode? Because light attracts bugs.',
    'My Wi-Fi went down for five minutes today, so I had to talk to my family. They seem like nice people.',
    'Why did the scarecrow win an award? Because he was outstanding in his field.',
    'I told my laptop I needed a break. Now it falls asleep every time I stop typing.',
  ],
  roman: [
    'Mobile doctor ke paas gaya aur bola: Doctor sahab, meri battery jaldi down ho jati hai. Doctor bola: Tumhe charging ki nahi, thora araam ki zaroorat hai!',
    'Ek aadmi ne Wi-Fi se kaha: Tum bohat slow ho! Wi-Fi bola: Main slow nahi hoon, main tumhare sabar ka test le raha hoon.',
    'Ustaad ne poocha: Bijli kya hai? Student bola: Sir, woh cheez hai jo chali jaye to sab ko yaad aati hai!',
    'Maine apne laptop se kaha: Mujhe break chahiye. Ab woh har do minute baad so jata hai!',
  ],
  ur: [
    'موبائل ڈاکٹر کے پاس گیا اور بولا: ڈاکٹر صاحب، میری بیٹری جلدی ڈاؤن ہو جاتی ہے۔ ڈاکٹر بولا: تمہیں چارجنگ کی نہیں، تھوڑا آرام کی ضرورت ہے!',
    'ایک آدمی نے وائی فائی سے کہا: تم بہت سلو ہو! وائی فائی بولا: میں سلو نہیں ہوں، میں تمہارے صبر کا ٹیسٹ لے رہا ہوں۔',
    'استاد نے پوچھا: بجلی کیا ہے؟ طالب علم بولا: سر، وہ چیز ہے جو چلی جائے تو سب کو یاد آتی ہے!',
    'میں نے اپنے لیپ ٹاپ سے کہا: مجھے بریک چاہیے۔ اب وہ ہر دو منٹ بعد سو جاتا ہے!',
  ],
};
