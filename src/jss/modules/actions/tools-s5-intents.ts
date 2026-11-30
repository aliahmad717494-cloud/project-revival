// @ts-nocheck
/**
 * Tools §AG Stream 5 — voice intent patterns (EN + Urdu script + Roman Urdu).
 *
 * The coordinator wires these into src/modules/command-engine/parser.ts
 * (new ParsedCommand kinds `tool_<id>` with an optional `target`
 * slot for a hostname/URL/domain). Patterns are matched case-insensitively
 * on normalised text; nothing here guesses — an unmatched utterance
 * stays `unknown`.
 *
 * Kinds (20): tool_image_resizer, tool_image_cropper, tool_image_to_pdf,
 * tool_pdf_to_images, tool_pdf_merger, tool_pdf_splitter,
 * tool_pdf_compressor, tool_ocr, tool_video_to_mp3, tool_video_trimmer,
 * tool_ip_checker, tool_dns_lookup, tool_domain_checker,
 * tool_website_status, tool_ping_test, tool_wifi_signal,
 * tool_port_checker, tool_http_headers, tool_link_checker, tool_qr_wifi.
 */

export interface S5IntentPattern {
  kind: string;
  patterns: { en: string[]; ur: string[]; roman: string[] };
}

export const TOOLS_S5_INTENTS: S5IntentPattern[] = [
  { kind: 'tool_image_resizer', patterns: {
    en: ['resize (an|the|my) image', 'resize image', 'make (an|the|my) image smaller', 'shrink (an|the) image', 'image resizer', 'change image size'],
    ur: ['تصویر چھوٹی کریں', 'تصویر کا سائز بدلیں', 'امیج ری سائزر'],
    roman: ['tasveer chhoti karein', 'tasveer ka size badlein', 'image resizer', 'tasveer resize karein'] } },
  { kind: 'tool_image_cropper', patterns: {
    en: ['crop (an|the|my) image', 'crop image', 'image cropper', 'cut (an|the) image'],
    ur: ['تصویر کراپ کریں', 'تصویر کاٹیں', 'امیج کراپر'],
    roman: ['tasveer crop karein', 'tasveer kaatein', 'image cropper'] } },
  { kind: 'tool_image_to_pdf', patterns: {
    en: ['(convert|turn|make) (an|the|my) image to pdf', 'image to pdf', 'photo to pdf', 'picture to pdf'],
    ur: ['تصویر کو پی ڈی ایف بنائیں', 'امیج ٹو پی ڈی ایف', 'تصویر سے پی ڈی ایف'],
    roman: ['tasveer ko pdf banayein', 'image to pdf', 'tasveer se pdf'] } },
  { kind: 'tool_pdf_to_images', patterns: {
    en: ['(convert|turn) pdf to images', 'pdf to images', 'pdf to image', 'extract images from pdf'],
    ur: ['پی ڈی ایف کو تصویر بنائیں', 'پی ڈی ایف ٹو امیج'],
    roman: ['pdf ko tasveer banayein', 'pdf to images'] } },
  { kind: 'tool_pdf_merger', patterns: {
    en: ['merge pdfs?', 'merge (the|my) pdf', 'combine pdfs?', 'pdf merger', 'join pdfs?'],
    ur: ['پی ڈی ایف ملائیں', 'پی ڈی ایف مرجر'],
    roman: ['pdf milayein', 'pdf merger'] } },
  { kind: 'tool_pdf_splitter', patterns: {
    en: ['split (a|the|my) pdf', 'pdf splitter', 'split pdf into pages'],
    ur: ['پی ڈی ایف الگ کریں', 'پی ڈی ایف اسپلٹر'],
    roman: ['pdf alag karein', 'pdf splitter'] } },
  { kind: 'tool_pdf_compressor', patterns: {
    en: ['compress (a|the|my) pdf', 'pdf compressor', 'make pdf smaller', 'reduce pdf size'],
    ur: ['پی ڈی ایف چھوٹی کریں', 'پی ڈی ایف کمپریسر'],
    roman: ['pdf chhoti karein', 'pdf compressor'] } },
  { kind: 'tool_ocr', patterns: {
    en: ['read text from (an|the|my) image', 'extract text from (an|the) image', 'ocr', 'text extractor', 'scan (an|the) image for text', 'what does (this|the) image say'],
    ur: ['تصویر سے لفظ پڑھیں', 'تصویر کا متن نکالیں', 'او سی آر'],
    roman: ['tasveer se lafz parhein', 'tasveer ka matan nikalein', 'ocr', 'tasveer se text nikalein'] } },
  { kind: 'tool_video_to_mp3', patterns: {
    en: ['(convert|turn) video to mp3', 'video to mp3', 'extract audio from video', 'video to audio'],
    ur: ['ویڈیو کو ایم پی تھری بنائیں', 'ویڈیو ٹو ایم پی تھری'],
    roman: ['video ko mp3 banayein', 'video to mp3'] } },
  { kind: 'tool_video_trimmer', patterns: {
    en: ['trim (a|the|my) video', 'cut (a|the|my) video', 'video trimmer', 'shorten (a|the|my) video'],
    ur: ['ویڈیو تراشیں', 'ویڈیو کاٹیں', 'ویڈیو ٹرمر'],
    roman: ['video taraashein', 'video kaatein', 'video trimmer'] } },
  { kind: 'tool_ip_checker', patterns: {
    en: ['(what is|what\'s|show|check) my ip( address)?', 'ip address checker', 'check ip', 'my ip'],
    ur: ['میرا آئی پی کیا ہے', 'آئی پی چیک کریں'],
    roman: ['mera ip kya hai', 'ip check karein', 'mera ip'] } },
  { kind: 'tool_dns_lookup', patterns: {
    en: ['dns lookup', 'check dns( records)?( for)?', 'lookup dns'],
    ur: ['ڈی این ایس دیکھیں', 'ڈی این ایس چیک کریں'],
    roman: ['dns dekhein', 'dns check karein', 'dns lookup'] } },
  { kind: 'tool_domain_checker', patterns: {
    en: ['check (a|the|this) domain', 'domain checker', 'is (this|the) domain available', 'domain available'],
    ur: ['ڈومین چیک کریں', 'ڈومین دستیاب ہے'],
    roman: ['domain check karein', 'domain checker', 'domain dastiyab hai'] } },
  { kind: 'tool_website_status', patterns: {
    en: ['is (the|this) website (up|down)', 'website status', 'check website status', 'is .* (up|down)'],
    ur: ['ویب سائٹ چل رہی ہے', 'ویب سائٹ اسٹیٹس'],
    roman: ['website chal rahi hai', 'website status'] } },
  { kind: 'tool_ping_test', patterns: {
    en: ['ping test', 'ping .*', 'test ping', 'check ping'],
    ur: ['پنگ چیک کریں', 'پنگ ٹیسٹ'],
    roman: ['ping check karein', 'ping test'] } },
  { kind: 'tool_wifi_signal', patterns: {
    en: ['wifi signal', 'wi-fi signal', 'check wifi signal', 'wifi strength', 'how strong is (my|the) wifi'],
    ur: ['وائی فائی سگنل', 'وائی فائی کتنا مضبوط ہے'],
    roman: ['wifi signal', 'wifi kitna mazboot hai'] } },
  { kind: 'tool_port_checker', patterns: {
    en: ['check port', 'port checker', 'is port .* open'],
    ur: ['پورٹ چیک کریں', 'پورٹ کھلا ہے'],
    roman: ['port check karein', 'port checker'] } },
  { kind: 'tool_http_headers', patterns: {
    en: ['(check|show|fetch) http headers', 'http header checker', 'http headers for'],
    ur: ['ایچ ٹی ٹی پی ہیڈرز دیکھیں'],
    roman: ['http headers dekhein', 'http header check karein'] } },
  { kind: 'tool_link_checker', patterns: {
    en: ['check (this|the|a) link', 'link checker', 'is (this|the) link (working|broken|valid)'],
    ur: ['لنک چیک کریں', 'لنک کام کر رہا ہے'],
    roman: ['link check karein', 'link checker'] } },
  { kind: 'tool_qr_wifi', patterns: {
    en: ['scan (a|the) wifi qr( code)?', 'qr wifi', 'read wifi qr( code)?', 'wifi qr (code )?(reader|scanner)'],
    ur: ['وائی فائی کیو آر اسکین کریں', 'کیو آر وائی فائی'],
    roman: ['wifi qr scan karein', 'qr wifi', 'wifi qr parhein'] } },
];
