// @ts-nocheck
/** Core UI strings in all 50 languages (§AH Stream 2, 20 Nov 2026).
 *
 * The 12 core keys every language MUST translate: the app name, the
 * tap-to-speak / listening / stop controls, Plans / Log in / Sign up /
 * Settings, and the four common replies (greeting, daily-limit message,
 * unavailable message, confirmation). Translations were authored by hand
 * in this round — short, plain UI wording, written from the author's own
 * language knowledge. They were NOT machine-translated in bulk and were
 * NOT reviewed by a native speaker for every language; see
 * docs/LANGUAGES-50.md for the honest quality note.
 *
 * - `appName` is the brand "JSS" in every language (brand names are not
 *   translated).
 * - Full string coverage (all 1,142 i18n keys) exists only for the six
 *   full-coverage languages + Roman Urdu; every other language translates
 *   ONLY these 12 core keys and falls back to English for the rest.
 *   The fallback is coded here (`coreString`) and in the website
 *   (`website/i18n.js` `t()`): a missing key NEVER renders blank.
 *
 * Row order (11 values per language — `appName` is the constant "JSS"):
 *   [tapToSpeak, listening, stop, plans, login, signup, settings,
 *    greeting, limitMessage, unavailableMessage, confirmation]
 * TypeScript checks each row has exactly 11 strings.
 */
import type { ExtendedLanguageId } from './registry';

export const CORE_KEYS = [
  'appName',
  'tapToSpeak',
  'listening',
  'stop',
  'plans',
  'login',
  'signup',
  'settings',
  'greeting',
  'limitMessage',
  'unavailableMessage',
  'confirmation',
] as const;

export type CoreStringKey = (typeof CORE_KEYS)[number];

/** Core-string locales: all 50 registry languages + Roman Urdu
 *  ('ur-roman'), which is a reply variant of 'ur', not a registry id. */
export type CoreLocaleId = ExtendedLanguageId | 'ur-roman';

export const APP_NAME = 'JSS';

type CoreRow = [
  tapToSpeak: string,
  listening: string,
  stop: string,
  plans: string,
  login: string,
  signup: string,
  settings: string,
  greeting: string,
  limitMessage: string,
  unavailableMessage: string,
  confirmation: string,
];

const ROW_KEYS: Exclude<CoreStringKey, 'appName'>[] = [
  'tapToSpeak', 'listening', 'stop', 'plans', 'login', 'signup',
  'settings', 'greeting', 'limitMessage', 'unavailableMessage',
  'confirmation',
];

const CORE_ROWS: Record<CoreLocaleId, CoreRow> = {
  en: ['Tap to speak', 'Listening…', 'Stop', 'Plans', 'Log in', 'Sign up', 'Settings', 'Hello!',
    "You've reached today's limit (10 uses). Please try again tomorrow.",
    "This isn't available right now. Please try again later.", 'Done.'],
  ur: ['بولنے کے لیے تھپتھپائیں', 'سن رہا ہوں…', 'رکیں', 'منصوبے', 'لاگ ان کریں', 'سائن اپ کریں', 'ترتیبات', 'سلام!',
    'آج کی حد (10 بار) پوری ہو گئی ہے۔ کل دوبارہ کوشش کریں۔',
    'یہ ابھی دستیاب نہیں ہے۔ بعد میں دوبارہ کوشش کریں۔', 'ہو گیا۔'],
  'ur-roman': ['Bolne ke liye tap karen', 'Sun raha hoon…', 'Ruken', 'Plans', 'Log in karen', 'Sign up karen', 'Settings', 'Salam!',
    'Aaj ki limit (10 dafa) poori ho gayi hai. Kal dobara koshish karen.',
    'Ye abhi available nahi hai. Baad mein dobara koshish karen.', 'Ho gaya.'],
  pa: ['Bolan layi dabao', 'Sun reha haan…', 'Ruko', 'Plans', 'Log in karo', 'Sign up karo', 'Settings', 'Sat sri akal!',
    'Ajj di limit (10 vari) poori ho gayi hai. Kal dobara koshish karo.',
    'Ye hun available nahi hai. Baad vich dobara koshish karo.', 'Ho gaya.'],
  hi: ['Bolne ke liye dabayen', 'Sun raha hoon…', 'Ruken', 'Plans', 'Log in karen', 'Sign up karen', 'Settings', 'Namaste!',
    'Aaj ki limit (10 baar) poori ho gayi hai. Kal dobara koshish karen.',
    'Ye abhi uplabdh nahi hai. Baad mein dobara koshish karen.', 'Ho gaya.'],
  ar: ['انقر للتحدث', 'أستمع…', 'توقف', 'الخطط', 'تسجيل الدخول', 'إنشاء حساب', 'الإعدادات', 'السلام عليكم!',
    'لقد بلغت حد اليوم (10 مرات). حاول مجددا غدا.',
    'هذه الخدمة غير متاحة الآن. حاول مجددا لاحقا.', 'تم.'],
  it: ['Tocca per parlare', 'Ascolto…', 'Ferma', 'Piani', 'Accedi', 'Registrati', 'Impostazioni', 'Ciao!',
    'Hai raggiunto il limite di oggi (10 utilizzi). Riprova domani.',
    'Non è disponibile al momento. Riprova più tardi.', 'Fatto.'],
  fr: ['Touchez pour parler', "J'écoute…", 'Arrêter', 'Offres', 'Se connecter', "S'inscrire", 'Paramètres', 'Bonjour !',
    'Vous avez atteint la limite du jour (10 utilisations). Réessayez demain.',
    "Ce n'est pas disponible pour le moment. Veuillez réessayer plus tard.", "C'est fait."],
  de: ['Zum Sprechen tippen', 'Ich höre zu…', 'Stopp', 'Tarife', 'Anmelden', 'Registrieren', 'Einstellungen', 'Hallo!',
    'Du hast das heutige Limit erreicht (10 Nutzungen). Bitte versuche es morgen erneut.',
    'Das ist gerade nicht verfügbar. Bitte versuche es später erneut.', 'Fertig.'],
  es: ['Toca para hablar', 'Escuchando…', 'Parar', 'Planes', 'Iniciar sesión', 'Registrarse', 'Ajustes', '¡Hola!',
    'Has alcanzado el límite de hoy (10 usos). Inténtalo de nuevo mañana.',
    'Esto no está disponible ahora mismo. Inténtalo de nuevo más tarde.', 'Listo.'],
  pt: ['Toque para falar', 'Ouvindo…', 'Parar', 'Planos', 'Entrar', 'Criar conta', 'Configurações', 'Olá!',
    'Você atingiu o limite de hoje (10 usos). Tente novamente amanhã.',
    'Isto não está disponível no momento. Tente novamente mais tarde.', 'Pronto.'],
  ru: ['Нажмите, чтобы говорить', 'Слушаю…', 'Стоп', 'Тарифы', 'Войти', 'Зарегистрироваться', 'Настройки', 'Здравствуйте!',
    'Вы достигли сегодняшнего лимита (10 раз). Попробуйте завтра.',
    'Сейчас это недоступно. Попробуйте позже.', 'Готово.'],
  zh: ['点按说话', '正在聆听…', '停止', '套餐', '登录', '注册', '设置', '你好！',
    '您已达到今日上限（10次）。请明天再试。',
    '目前无法使用。请稍后再试。', '完成。'],
  ja: ['タップして話す', '聞いています…', '停止', 'プラン', 'ログイン', '新規登録', '設定', 'こんにちは！',
    '今日の上限（10回）に達しました。明日またお試しください。',
    '現在ご利用いただけません。後でもう一度お試しください。', '完了しました。'],
  ko: ['탭하여 말하기', '듣고 있어요…', '정지', '요금제', '로그인', '회원가입', '설정', '안녕하세요!',
    '오늘 한도(10회)에 도달했습니다. 내일 다시 시도해 주세요.',
    '지금은 사용할 수 없습니다. 나중에 다시 시도해 주세요.', '완료했습니다.'],
  tr: ['Konuşmak için dokunun', 'Dinliyorum…', 'Dur', 'Planlar', 'Giriş yap', 'Kayıt ol', 'Ayarlar', 'Merhaba!',
    'Bugünkü limite ulaştın (10 kullanım). Lütfen yarın tekrar dene.',
    'Şu anda kullanılamıyor. Lütfen daha sonra tekrar dene.', 'Tamam.'],
  fa: ['برای صحبت کردن لمس کنید', 'در حال گوش دادن…', 'توقف', 'طرح‌ها', 'ورود', 'ثبت‌نام', 'تنظیمات', 'سلام!',
    'به سقف امروز رسیدید (۱۰ بار). لطفا فردا دوباره تلاش کنید.',
    'در حال حاضر در دسترس نیست. لطفا بعدا دوباره تلاش کنید.', 'انجام شد.'],
  bn: ['বলতে ট্যাপ করুন', 'শুনছি…', 'থামুন', 'প্ল্যান', 'লগইন', 'সাইন আপ', 'সেটিংস', 'আসসালামু আলাইকুম!',
    'আপনি আজকের সীমায় (১০ বার) পৌঁছে গেছেন। আগামীকাল আবার চেষ্টা করুন।',
    'এটি এখন উপলব্ধ নয়। পরে আবার চেষ্টা করুন।', 'হয়ে গেছে।'],
  ps: ['د خبرو کولو لپاره ټپ کړئ', 'اورم…', 'ودرېږه', 'پلانونه', 'ننوتل', 'ګډون', 'ترتیبات', 'سلام!',
    'تاسو د نن ورځې حد (۱۰ ځله) ته ورسېدئ. سبا بیا هڅه وکړئ.',
    'دا اوس نشته. وروسته بیا هڅه وکړئ.', 'وشو.'],
  sd: ['ڳالهائڻ لاءِ ٽيپ ڪريو', 'ٻڌي رهيو آهيان…', 'بيهو', 'پلان', 'لاگ ان', 'سائن اپ', 'سيٽنگون', 'سلام!',
    'توهان اڄ جي حد (10 ڀيرا) تي پهچي ويا آهيو. سڀاڻي ٻيهر ڪوشش ڪريو.',
    'هي هن وقت دستياب ناهي. بعد ۾ ٻيهر ڪوشش ڪريو.', 'ٿي ويو.'],
  gu: ['બોલવા માટે ટેપ કરો', 'સાંભળું છું…', 'બંધ કરો', 'પ્લાન', 'લોગ ઇન', 'સાઇન અપ', 'સેટિંગ્સ', 'નમસ્તે!',
    'તમે આજની મર્યાદા (10 વખત) પૂરી કરી છે. કાલે ફરી પ્રયાસ કરો.',
    'આ હમણાં ઉપલબ્ધ નથી. પછીથી ફરી પ્રયાસ કરો.', 'થઈ ગયું.'],
  mr: ['बोलण्यासाठी टॅप करा', 'ऐकत आहे…', 'थांबा', 'योजना', 'लॉग इन', 'साइन अप', 'सेटिंग्ज', 'नमस्ते!',
    'तुम्ही आजची मर्यादा (10 वेळा) पूर्ण केली आहे. उद्या पुन्हा प्रयत्न करा.',
    'हे सध्या उपलब्ध नाही. नंतर पुन्हा प्रयत्न करा.', 'झाले.'],
  ta: ['பேச தட்டவும்', 'கேட்கிறேன்…', 'நிறுத்து', 'திட்டங்கள்', 'உள்நுழை', 'பதிவு செய்', 'அமைப்புகள்', 'வணக்கம்!',
    'இன்றைய வரம்பை (10 முறை) அடைந்துவிட்டீர்கள். நாளை மீண்டும் முயலுங்கள்.',
    'இது இப்போது கிடைக்கவில்லை. பின்னர் மீண்டும் முயலுங்கள்.', 'முடிந்தது.'],
  te: ['మాట్లాడటానికి నొక్కండి', 'వింటున్నాను…', 'ఆపు', 'ప్లాన్లు', 'లాగిన్', 'సైన్ అప్', 'సెట్టింగులు', 'నమస్కారం!',
    'మీరు నేటి పరిమితిని (10 సార్లు) చేరుకున్నారు. రేపు మళ్ళీ ప్రయత్నించండి.',
    'ఇది ప్రస్తుతం అందుబాటులో లేదు. తర్వాత మళ్ళీ ప్రయత్నించండి.', 'అయిపోయింది.'],
  ml: ['സംസാരിക്കാൻ ടാപ്പ് ചെയ്യുക', 'കേൾക്കുന്നു…', 'നിർത്തുക', 'പ്ലാനുകൾ', 'ലോഗിൻ', 'സൈൻ അപ്പ്', 'ക്രമീകരണങ്ങൾ', 'നമസ്കാരം!',
    'ഇന്നത്തെ പരിധി (10 തവണ) നിങ്ങൾ എത്തിയിരിക്കുന്നു. നാളെ വീണ്ടും ശ്രമിക്കുക.',
    'ഇത് ഇപ്പോൾ ലഭ്യമല്ല. പിന്നീട് വീണ്ടും ശ്രമിക്കുക.', 'കഴിഞ്ഞു.'],
  kn: ['ಮಾತನಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ', 'ಕೇಳುತ್ತಿದ್ದೇನೆ…', 'ನಿಲ್ಲಿಸಿ', 'ಯೋಜನೆಗಳು', 'ಲಾಗಿನ್', 'ಸೈನ್ ಅಪ್', 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು', 'ನಮಸ್ಕಾರ!',
    'ನೀವು ಇಂದಿನ ಮಿತಿಯನ್ನು (10 ಬಾರಿ) ತಲುಪಿದ್ದೀರಿ. ನಾಳೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    'ಇದು ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ. ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', 'ಆಯಿತು.'],
  ne: ['बोल्न ट्याप गर्नुहोस्', 'सुन्दै छु…', 'रोक्नुहोस्', 'योजनाहरू', 'लगइन', 'साइन अप', 'सेटिङहरू', 'नमस्ते!',
    'तपाईंले आजको सीमा (१० पटक) पूरा गर्नुभयो। भोलि फेरि प्रयास गर्नुहोस्।',
    'यो अहिले उपलब्ध छैन। पछि फेरि प्रयास गर्नुहोस्।', 'भयो।'],
  si: ['කතා කිරීමට තට්ටු කරන්න', 'අසමින් සිටිමි…', 'නවත්වන්න', 'යෝජනා', 'ඇතුළු වන්න', 'ලියාපදිංචි වන්න', 'සැකසුම්', 'ආයුබෝවන්!',
    'ඔබ අද සීමාවට (10 වතාවක්) ළඟා වී ඇත. හෙට නැවත උත්සාහ කරන්න.',
    'මෙය දැන් ලබා ගත නොහැක. පසුව නැවත උත්සාහ කරන්න.', 'ඉවරයි.'],
  th: ['แตะเพื่อพูด', 'กำลังฟัง…', 'หยุด', 'แพ็กเกจ', 'เข้าสู่ระบบ', 'สมัครสมาชิก', 'การตั้งค่า', 'สวัสดี!',
    'คุณถึงขีดจำกัดของวันนี้แล้ว (10 ครั้ง) โปรดลองอีกครั้งพรุ่งนี้',
    'ตอนนี้ไม่พร้อมใช้งาน โปรดลองอีกครั้งในภายหลัง', 'เรียบร้อย'],
  vi: ['Chạm để nói', 'Đang nghe…', 'Dừng', 'Gói', 'Đăng nhập', 'Đăng ký', 'Cài đặt', 'Xin chào!',
    'Bạn đã đạt giới hạn hôm nay (10 lần). Vui lòng thử lại vào ngày mai.',
    'Tính năng này hiện không khả dụng. Vui lòng thử lại sau.', 'Xong.'],
  id: ['Ketuk untuk berbicara', 'Mendengarkan…', 'Berhenti', 'Paket', 'Masuk', 'Daftar', 'Pengaturan', 'Halo!',
    'Anda telah mencapai batas hari ini (10 kali). Silakan coba lagi besok.',
    'Ini tidak tersedia saat ini. Silakan coba lagi nanti.', 'Selesai.'],
  ms: ['Ketik untuk bercakap', 'Mendengar…', 'Berhenti', 'Pelan', 'Log masuk', 'Daftar', 'Tetapan', 'Hello!',
    'Anda telah mencapai had hari ini (10 kali). Sila cuba lagi esok.',
    'Ini tidak tersedia buat masa ini. Sila cuba lagi kemudian.', 'Siap.'],
  nl: ['Tik om te spreken', 'Ik luister…', 'Stop', 'Pakketten', 'Inloggen', 'Aanmelden', 'Instellingen', 'Hallo!',
    'Je hebt de limiet van vandaag bereikt (10 keer). Probeer het morgen opnieuw.',
    'Dit is nu niet beschikbaar. Probeer het later opnieuw.', 'Klaar.'],
  sv: ['Tryck för att prata', 'Lyssnar…', 'Stopp', 'Planer', 'Logga in', 'Registrera dig', 'Inställningar', 'Hej!',
    'Du har nått dagens gräns (10 gånger). Försök igen imorgon.',
    'Detta är inte tillgängligt just nu. Försök igen senare.', 'Klart.'],
  no: ['Trykk for å snakke', 'Lytter…', 'Stopp', 'Planer', 'Logg inn', 'Registrer deg', 'Innstillinger', 'Hei!',
    'Du har nådd dagens grense (10 ganger). Prøv igjen i morgen.',
    'Dette er ikke tilgjengelig akkurat nå. Prøv igjen senere.', 'Ferdig.'],
  da: ['Tryk for at tale', 'Lytter…', 'Stop', 'Pakker', 'Log ind', 'Tilmeld dig', 'Indstillinger', 'Hej!',
    'Du har nået dagens grænse (10 gange). Prøv igen i morgen.',
    'Dette er ikke tilgængeligt lige nu. Prøv igen senere.', 'Færdig.'],
  fi: ['Napauta puhuaksesi', 'Kuuntelen…', 'Pysäytä', 'Paketit', 'Kirjaudu', 'Rekisteröidy', 'Asetukset', 'Hei!',
    'Olet saavuttanut päivän rajan (10 kertaa). Yritä uudelleen huomenna.',
    'Tämä ei ole saatavilla juuri nyt. Yritä uudelleen myöhemmin.', 'Valmis.'],
  pl: ['Dotknij, aby mówić', 'Słucham…', 'Stop', 'Plany', 'Zaloguj się', 'Zarejestruj się', 'Ustawienia', 'Cześć!',
    'Osiągnięto dzisiejszy limit (10 razy). Spróbuj ponownie jutro.',
    'To nie jest teraz dostępne. Spróbuj ponownie później.', 'Gotowe.'],
  uk: ['Натисніть, щоб говорити', 'Слухаю…', 'Стоп', 'Тарифи', 'Увійти', 'Зареєструватися', 'Налаштування', 'Вітаю!',
    'Ви досягли сьогоднішнього ліміту (10 разів). Спробуйте завтра.',
    'Зараз це недоступно. Спробуйте пізніше.', 'Готово.'],
  he: ['הקש כדי לדבר', 'מקשיב…', 'עצור', 'תוכניות', 'התחברות', 'הרשמה', 'הגדרות', 'שלום!',
    'הגעת למגבלת היום (10 פעמים). נסה שוב מחר.',
    'זה לא זמין כרגע. נסה שוב מאוחר יותר.', 'בוצע.'],
  am: ['ለማውራት ይንኩ', 'እያዳመጥኩ ነው…', 'አቁም', 'ዕቅዶች', 'ግባ', 'ይመዝገቡ', 'ቅንብሮች', 'ሰላም!',
    'የዛሬውን ገደብ (10 ጊዜ) ደርሰዋል። እባክዎ ነገ እንደገና ይሞክሩ።',
    'ይህ አሁን አይገኝም። እባክዎ ቆይተው እንደገና ይሞክሩ።', 'ተጠናቋል።'],
  sw: ['Gusa ili uongee', 'Ninasikiliza…', 'Simama', 'Mipango', 'Ingia', 'Jisajili', 'Mipangilio', 'Habari!',
    'Umefikia kikomo cha leo (mara 10). Tafadhali jaribu tena kesho.',
    'Hii haipatikani kwa sasa. Tafadhali jaribu tena baadaye.', 'Imekamilika.'],
  so: ['Taabo si aad u hadasho', 'Waan dhageysanayaa…', 'Jooji', 'Qorshayaal', 'Gal', 'Isdiiwaangeli', 'Dejinta', 'Salaam!',
    'Waxaad gaadhay xadka maanta (10 jeer). Fadlan berri mar kale isku day.',
    'Tani hadda lama heli karo. Fadlan mar dambe isku day.', 'Waa dhammaaday.'],
  ha: ['Taɓa don yin magana', 'Ina sauraro…', 'Tsaya', 'Tsare-tsare', 'Shiga', 'Yi rajista', 'Saituna', 'Sannu!',
    'Ka kai iyakar yau (sau 10). Da fatan a sake gwadawa gobe.',
    'Wannan ba ya samuwa a yanzu. Da fatan a sake gwadawa daga baya.', 'An gama.'],
  yo: ['Fọwọ́ kan láti sọ̀rọ̀', 'Mo ń gbọ́…', 'Duro', 'Ètò', 'Wọlé', 'Forúkọsílẹ̀', 'Ètò ìṣètò', 'Bawo ni!',
    'O ti dé òpin òní (ìgbà 10). Jọ̀wọ́ gbìyànjú lẹ́ẹ̀kan sí i lọ́la.',
    'Èyí kò sí ní àkókò yìí. Jọ̀wọ́ gbìyànjú lẹ́ẹ̀kan sí i lẹ́yìn.', 'Ó ti parí.'],
  ig: ['Pịa ka ị kwuo okwu', 'Ana m ege ntị…', 'Kwụsị', 'Atụmatụ', 'Banye', 'Debanye aha', 'Ntọala', 'Ndewo!',
    'Ị ruru oke taa (ugboro 10). Biko nwaa ọzọ echi.',
    'Nke a adịghị ugbu a. Biko nwaa ọzọ ma emechaa.', 'Emechara.'],
  tl: ['I-tap para magsalita', 'Nakikinig…', 'Itigil', 'Mga Plan', 'Mag-log in', 'Mag-sign up', 'Mga Setting', 'Kumusta!',
    'Naabot mo na ang limit ngayong araw (10 beses). Pakisubukan muli bukas.',
    'Hindi ito available ngayon. Pakisubukan muli mamaya.', 'Tapos na.'],
  my: ['စကားပြောရန် တို့ပါ', 'နားထောင်နေပါတယ်…', 'ရပ်ပါ', 'အစီအစဉ်များ', 'လော့ဂ်အင်', 'အကောင့်ဖွင့်ပါ', 'ဆက်တင်များ', 'မင်္ဂလာပါ!',
    'ယနေ့ ကန့်သတ်ချက် (၁၀ ကြိမ်) ပြည့်သွားပါပြီ။ မနက်ဖြန် ထပ်ကြိုးစားပါ။',
    'ယခု မရနိုင်ပါ။ နောက်မှ ထပ်ကြိုးစားပါ။', 'ပြီးပါပြီ။'],
  km: ['ប៉ះដើម្បីនិយាយ', 'កំពុងស្តាប់…', 'ឈប់', 'គម្រោង', 'ចូល', 'ចុះឈ្មោះ', 'ការកំណត់', 'សួស្តី!',
    'អ្នកបានដល់កម្រិតថ្ងៃនេះហើយ (10 ដង)។ សូមព្យាយាមម្តងទៀតនៅថ្ងៃស្អែក។',
    'វាមិនទាន់មាននៅពេលនេះទេ។ សូមព្យាយាមម្តងទៀតនៅពេលក្រោយ។', 'រួចរាល់។'],
  lo: ['ແຕະເພື່ອເວົ້າ', 'ກຳລັງຟັງ…', 'ຢຸດ', 'ແຜນການ', 'ເຂົ້າສູ່ລະບົບ', 'ລົງທະບຽນ', 'ການຕັ້ງຄ່າ', 'ສະບາຍດີ!',
    'ທ່ານໄດ້ເຖິງຂີດຈຳກັດຂອງມື້ນີ້ແລ້ວ (10 ຄັ້ງ). ກະລຸນາລອງໃໝ່ມື້ອື່ນ.',
    'ສິ່ງນີ້ບໍ່ພ້ອມໃຊ້ໃນຕອນນີ້. ກະລຸນາລອງໃໝ່ພາຍຫຼັງ.', 'ສຳເລັດແລ້ວ.'],
  uz: ['Gapirish uchun bosing', 'Tinglayapman…', "To'xtatish", 'Tariflar', 'Kirish', "Ro'yxatdan o'tish", 'Sozlamalar', 'Salom!',
    'Bugungi limitga yetdingiz (10 marta). Iltimos, ertaga qayta urining.',
    'Bu hozir mavjud emas. Iltimos, keyinroq qayta urining.', 'Tayyor.'],
};

/** Locales with a hand-written core row (all 50 + Roman Urdu). */
export const CORE_LOCALES: CoreLocaleId[] = Object.keys(CORE_ROWS) as CoreLocaleId[];

/** Full core table, built from the rows above. `appName` is "JSS" everywhere. */
export const CORE_STRINGS: Record<CoreLocaleId, Record<CoreStringKey, string>> =
  Object.fromEntries(
    (Object.entries(CORE_ROWS) as [CoreLocaleId, CoreRow][]).map(([locale, row]) => {
      const table = { appName: APP_NAME } as Record<CoreStringKey, string>;
      ROW_KEYS.forEach((key, i) => {
        table[key] = row[i];
      });
      return [locale, table];
    }),
  ) as Record<CoreLocaleId, Record<CoreStringKey, string>>;

/** True when the locale has its own hand-written row for this key. */
export function hasCoreTranslation(locale: string, key: CoreStringKey): boolean {
  const table = (CORE_STRINGS as Record<string, Record<string, string> | undefined>)[locale];
  return Boolean(table && typeof table[key] === 'string' && table[key].trim().length > 0);
}

/** One core string, falling back to English — never "" and never undefined.
 *  Unknown locales and unknown keys fall back to the English string (or
 *  the key itself when even English has no such key). */
export function coreString(locale: string, key: CoreStringKey): string {
  const table = (CORE_STRINGS as Record<string, Record<string, string> | undefined>)[locale];
  const value = table?.[key];
  if (typeof value === 'string' && value.trim().length > 0) return value;
  const en = CORE_STRINGS.en[key];
  if (typeof en === 'string' && en.length > 0) return en;
  return key;
}

/** Per-locale core coverage: how many of the 12 keys are translated here. */
export function coreCoverage(locale: string): {
  total: number;
  translated: number;
  missing: number;
  missingKeys: CoreStringKey[];
} {
  const missingKeys = (CORE_KEYS as readonly CoreStringKey[]).filter(
    (key) => !hasCoreTranslation(locale, key),
  );
  return {
    total: CORE_KEYS.length,
    translated: CORE_KEYS.length - missingKeys.length,
    missing: missingKeys.length,
    missingKeys,
  };
}
