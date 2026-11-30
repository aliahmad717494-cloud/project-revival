// @ts-nocheck
/**
 * Tools §AG Stream 5 — voice reply strings (EN + Urdu script + Roman Urdu).
 *
 * The coordinator merges these into src/modules/command-engine/replies.ts.
 * Keys are `tool_<id>`; each entry is { en, ur, roman }. Voice actions
 * in tools-s5-*.ts use these via toolsS5Reply().
 * File tools cannot act on voice alone (voice cannot supply a file or a
 * hostname reliably), so their replies honestly direct the user to the
 * Tools panel; network tools with a spoken hostname do the real lookup
 * through the server route and report the real result.
 */

export type S5Reply = { en: string; ur: string; roman: string };

export const TOOLS_S5_STRINGS: Record<string, S5Reply> = {
  tool_image_resizer: {
    en: 'Open the Image Resizer in Tools, choose an image, and set the width or height — it resizes on your device, nothing is uploaded.',
    ur: 'ٹولز میں امیج ری سائزر کھولیں، تصویر چنیں اور چوڑائی یا اونچائی بتائیں — تصویر آپ کے آلے پر ہی چھوٹی ہوگی، کہیں اپ لوڈ نہیں ہوگی۔',
    roman: 'Tools mein Image Resizer kholein, tasveer chunein aur width ya height batayein — tasveer aap ke device par hi resize hogi, kahin upload nahi hogi.',
  },
  tool_image_cropper: {
    en: 'Open the Image Cropper in Tools, choose an image, and set the crop area — it crops on your device, nothing is uploaded.',
    ur: 'ٹولز میں امیج کراپر کھولیں، تصویر چنیں اور کراپ کا حصہ بتائیں — کراپ آپ کے آلے پر ہی ہوگا، کہیں اپ لوڈ نہیں ہوگا۔',
    roman: 'Tools mein Image Cropper kholein, tasveer chunein aur crop ka hissa batayein — crop aap ke device par hi hoga, kahin upload nahi hoga.',
  },
  tool_image_to_pdf: {
    en: 'Open Image to PDF in Tools and choose your images — they are turned into a PDF on your device, nothing is uploaded.',
    ur: 'ٹولز میں امیج ٹو پی ڈی ایف کھولیں اور اپنی تصویریں چنیں — وہ آپ کے آلے پر ہی پی ڈی ایف بن جائیں گی، کہیں اپ لوڈ نہیں ہوں گی۔',
    roman: 'Tools mein Image to PDF kholein aur apni tasveerein chunein — woh aap ke device par hi PDF ban jayengi, kahin upload nahi hongi.',
  },
  tool_pdf_to_images: {
    en: 'Open PDF to Images in Tools and choose a PDF — each page is rendered as a PNG image on your device.',
    ur: 'ٹولز میں پی ڈی ایف ٹو امیجز کھولیں اور پی ڈی ایف چنیں — ہر صفحہ آپ کے آلے پر پی این جی تصویر بن جائے گا۔',
    roman: 'Tools mein PDF to Images kholein aur PDF chunein — har safha aap ke device par PNG tasveer ban jayega.',
  },
  tool_pdf_merger: {
    en: 'Open PDF Merger in Tools, choose two or more PDFs in order, and merge them — it happens on your device, nothing is uploaded.',
    ur: 'ٹولز میں پی ڈی ایف مرجر کھولیں، دو یا زیادہ پی ڈی ایف ترتیب سے چنیں اور ملا لیں — یہ آپ کے آلے پر ہی ہوگا، کہیں اپ لوڈ نہیں ہوگا۔',
    roman: 'Tools mein PDF Merger kholein, do ya zyada PDF tarteeb se chunein aur mila lein — yeh aap ke device par hi hoga, kahin upload nahi hoga.',
  },
  tool_pdf_splitter: {
    en: 'Open PDF Splitter in Tools, choose a PDF, and give the page ranges — for example 1 to 3, 5 — and it splits on your device.',
    ur: 'ٹولز میں پی ڈی ایف اسپلٹر کھولیں، پی ڈی ایف چنیں اور صفحات بتائیں — مثلاً 1 سے 3، 5 — اور وہ آپ کے آلے پر ہی الگ ہو جائے گا۔',
    roman: 'Tools mein PDF Splitter kholein, PDF chunein aur safhaat batayein — masalan 1 se 3, 5 — aur woh aap ke device par hi alag ho jayega.',
  },
  tool_pdf_compressor: {
    en: 'Open PDF Compressor in Tools and choose a PDF. Honest note: it only removes structural overhead, so savings are usually small — the panel shows the before and after size.',
    ur: 'ٹولز میں پی ڈی ایف کمپریسر کھولیں اور پی ڈی ایف چنیں۔ صاف بات: یہ صرف اضافی ڈھانچہ ہٹاتا ہے، اس لیے بچت عام طور پر کم ہوتی ہے — پینل پہلے اور بعد کا سائز دکھاتا ہے۔',
    roman: 'Tools mein PDF Compressor kholein aur PDF chunein. Saaf baat: yeh sirf izafi dhancha hatata hai, is liye bachat aam tor par kam hoti hai — panel pehle aur baad ka size dikhata hai.',
  },
  tool_ocr: {
    en: 'Open the Text Extractor in Tools and choose an image — it reads the text from the image on your device. English works best; handwriting is unreliable.',
    ur: 'ٹولز میں ٹیکسٹ ایکسٹریکٹر کھولیں اور تصویر چنیں — وہ تصویر سے لفظ آپ کے آلے پر ہی پڑھے گا۔ انگریزی سب سے بہتر کام کرتی ہے؛ ہاتھ کی لکھائی قابلِ بھروسہ نہیں۔',
    roman: 'Tools mein Text Extractor kholein aur tasveer chunein — woh tasveer se lafz aap ke device par hi parhega. English sab se behtar kaam karti hai; haath ki likhai qabil-e-bharosa nahi.',
  },
  tool_video_to_mp3: {
    en: 'Video to MP3 is honestly not available: there is no free in-browser converter, so I will not offer a fake download. The Video tools panel shows what your video file contains.',
    ur: 'ویڈیو ٹو ایم پی تھری واقعی دستیاب نہیں: براؤزر میں کوئی مفت کنورٹر نہیں، اس لیے میں جعلی ڈاؤن لوڈ نہیں دوں گا۔ ویڈیو ٹولز پینل آپ کی ویڈیو کی معلومات دکھاتا ہے۔',
    roman: 'Video to MP3 waqai dastiyab nahi: browser mein koi muft converter nahi, is liye mein jaali download nahi doon ga. Video tools panel aap ki video ki maloomat dikhata hai.',
  },
  tool_video_trimmer: {
    en: 'Video trimming as a new file is honestly not available: there is no free in-browser video transcoder. The Video tools panel lets you preview an in and out range, but it cannot export a trimmed file.',
    ur: 'ویڈیو تراش کر نئی فائل بنانا واقعی دستیاب نہیں: براؤزر میں کوئی مفت ویڈیو ٹرانس کوڈر نہیں۔ ویڈیو ٹولز پینل شروع اور آخر کی حد کا پیش نظارہ دیتا ہے، مگر تراشی ہوئی فائل نہیں بنا سکتا۔',
    roman: 'Video taraash kar nayi file banana waqai dastiyab nahi: browser mein koi muft video transcoder nahi. Video tools panel shuru aur aakhir ki hadd ka preview deta hai, magar taraashi hui file nahi bana sakta.',
  },
  tool_ip_checker: {
    en: 'Checking your IP address now.',
    ur: 'آپ کا آئی پی ایڈریس ابھی چیک کر رہا ہوں۔',
    roman: 'Aap ka IP address abhi check kar raha hoon.',
  },
  tool_dns_lookup: {
    en: 'Looking up DNS records now.',
    ur: 'ڈی این ایس ریکارڈ ابھی دیکھ رہا ہوں۔',
    roman: 'DNS record abhi dekh raha hoon.',
  },
  tool_domain_checker: {
    en: 'Checking that domain now.',
    ur: 'یہ ڈومین ابھی چیک کر رہا ہوں۔',
    roman: 'Yeh domain abhi check kar raha hoon.',
  },
  tool_website_status: {
    en: 'Checking whether that website is up now.',
    ur: 'یہ ویب سائٹ چل رہی ہے یا نہیں، ابھی چیک کر رہا ہوں۔',
    roman: 'Yeh website chal rahi hai ya nahi, abhi check kar raha hoon.',
  },
  tool_ping_test: {
    en: 'Running a connection timing test now. Note: this measures TCP connect time, not an ICMP ping.',
    ur: 'کنکشن کا وقت ابھی ناپ رہا ہوں۔ نوٹ: یہ ٹی سی پی کنکٹ کا وقت ہے، آئی سی ایم پی پنگ نہیں۔',
    roman: 'Connection ka waqt abhi naap raha hoon. Note: yeh TCP connect ka waqt hai, ICMP ping nahi.',
  },
  tool_wifi_signal: {
    en: 'Wi-Fi signal cannot be read in the web app — browsers do not expose it. On the Android app it works through the Wi-Fi plugin.',
    ur: 'ویب ایپ میں وائی فائی سگنل نہیں پڑھا جا سکتا — براؤزر یہ معلومات نہیں دیتے۔ اینڈرائیڈ ایپ میں یہ وائی فائی پلگ ان سے کام کرتا ہے۔',
    roman: 'Web app mein Wi-Fi signal nahi parha ja sakta — browser yeh maloomat nahi dete. Android app mein yeh Wi-Fi plugin se kaam karta hai.',
  },
  tool_port_checker: {
    en: 'Checking that port now.',
    ur: 'یہ پورٹ ابھی چیک کر رہا ہوں۔',
    roman: 'Yeh port abhi check kar raha hoon.',
  },
  tool_http_headers: {
    en: 'Fetching the HTTP headers now.',
    ur: 'ایچ ٹی ٹی پی ہیڈرز ابھی لا رہا ہوں۔',
    roman: 'HTTP headers abhi la raha hoon.',
  },
  tool_link_checker: {
    en: 'Checking that link now.',
    ur: 'یہ لنک ابھی چیک کر رہا ہوں۔',
    roman: 'Yeh link abhi check kar raha hoon.',
  },
  tool_qr_wifi: {
    en: 'Open the QR Wi-Fi Reader in Tools and scan a Wi-Fi QR code with your camera or an image — it reads the network name and password from the code.',
    ur: 'ٹولز میں کیو آر وائی فائی ریڈر کھولیں اور وائی فائی کیو آر کوڈ کیمرے یا تصویر سے اسکین کریں — وہ کوڈ سے نیٹ ورک کا نام اور پاس ورڈ پڑھے گا۔',
    roman: 'Tools mein QR Wi-Fi Reader kholein aur Wi-Fi QR code camera ya tasveer se scan karein — woh code se network ka naam aur password parhega.',
  },
};

/** Pick the reply for a language: 'en' | 'ur' | 'roman'. Defaults to English. */
export function toolsS5Reply(key: string, language: string): string {
  const r = TOOLS_S5_STRINGS[key];
  if (!r) return '';
  if (language === 'ur') return r.ur;
  if (language === 'roman') return r.roman;
  return r.en;
}
