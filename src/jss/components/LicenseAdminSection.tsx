// @ts-nocheck
/**
 * License admin section — Client Delivery Model v2 (§AC, Stream E, 19 Nov 2026).
 *
 * Admin Panel control for the light license server:
 * - Issue a license (email + plan + optional device label / daily
 *   limit / agents). The raw key is shown ONCE, at issue time.
 * - List licenses with status + today's usage; pause / unpause /
 *   block / unblock / deactivate / reactivate.
 * - Per-client daily limit + which agents a license may use.
 * - Deactivation requests (client asks to move a license to another
 *   device): approve (deactivates + unbinds the device) or deny.
 * - License settings: grace period (approved default 72h) + the
 *   default first-4 agents (Sales / Research / Marketing /
 *   Customer Support) — all admin-changeable.
 *
 * Server contract (server/lib/license-routes.js; mounted by the
 * coordinator — see docs/ac-integration-e.md):
 *   GET  /api/v1/admin/licenses
 *   POST /api/v1/admin/licenses
 *   POST /api/v1/admin/licenses/:id/pause|unpause|block|unblock|deactivate|reactivate
 *   PUT  /api/v1/admin/licenses/:id/limit   { dailyLimit }
 *   PUT  /api/v1/admin/licenses/:id/agents  { agents }
 *   GET  /api/v1/admin/licenses/deactivation-requests
 *   POST /api/v1/admin/licenses/deactivation-requests/:id/approve|deny
 *   GET  /api/v1/admin/license-settings
 *   PUT  /api/v1/admin/license-settings     { graceHours?, defaultAgents? }
 *
 * BYOC-only: there is NO managed-keys tier. Client API keys never
 * appear here and never go to the license server. Checkout stays
 * 501 payment_unavailable (subscriptions.js) — no payment rail.
 * Honest limit (shown in the panel): a client-side build can never
 * be 100% unhackable — protection is compiled + obfuscated +
 * encrypted + license-bound.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface LicenseAdminRow {
  id: string;
  keyHint: string;
  clientEmail: string;
  planId: string;
  planPriceUsd: number | null;
  status: string;
  deviceBound: boolean;
  deviceLabel: string | null;
  agents: string[];
  dailyLimit: number | null;
  perLicenseDailyLimit: number | null;
  graceHours: number | null;
  issuedAt: number;
  expiresAt: number | null;
  lastVerifiedAt: number | null;
  usageToday?: number;
  day?: string;
}

export interface DeactivationRequestRow {
  id: string;
  licenseId: string;
  reason: string | null;
  status: string;
  requestedBy: string | null;
  decidedBy: string | null;
  decidedAt: number | null;
  createdAt: number;
}

export const LICENSE_AGENT_OPTIONS = [
  { id: 'sales', label: 'Sales' },
  { id: 'research', label: 'Research' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'customer-support', label: 'Customer Support' },
];

export const LICENSE_PLAN_OPTIONS = [
  { id: 'basic', label: 'Basic — $1/month (50 messages/day)' },
  { id: 'standard', label: 'Standard — $10/month (200 messages/day)' },
  { id: 'premium', label: 'Premium — $100/month (1000 messages/day)' },
];

/**
 * License admin strings in all 7 language variants — the same
 * pattern as src/dialer/dialer-strings.ts (DialerLangVariant):
 * 'en' | 'ur' | 'ur-roman' | 'pa' | 'hi' | 'ar' | 'it'.
 * Scripts follow the dialer convention: ur = Urdu script, ur-roman =
 * Roman Urdu, pa = Roman Punjabi, hi = Roman Hindi, ar = Arabic
 * script, it = Italian. English is the fallback (never a crash,
 * never an empty string). The completeness test in
 * tests/license-admin-section.test.tsx asserts every variant has
 * every key. Server-driven messages (errors from the license API)
 * are NOT in this table — they arrive in English/Roman Urdu from
 * the server.
 */
export type LicenseLangVariant = 'en' | 'ur' | 'ur-roman' | 'pa' | 'hi' | 'ar' | 'it';

export type LicenseStringKey =
  | 'sectionTitle' | 'sectionIntro' | 'loading' | 'saved'
  | 'issueHeading' | 'emailLabel' | 'emailPlaceholder' | 'planLabel'
  | 'deviceLabel' | 'devicePlaceholder' | 'dailyLimitLabel' | 'agentsLegend'
  | 'issueButton' | 'licensesHeading' | 'noLicenses'
  | 'deactivationHeading' | 'deactivationNote' | 'noRequests'
  | 'settingsHeading' | 'graceLabel' | 'defaultAgentsLegend' | 'saveSettingsButton'
  | 'saveLimitButton' | 'pause' | 'unpause' | 'block' | 'unblock'
  | 'deactivate' | 'reactivate' | 'approve' | 'deny'
  | 'keyOnceNote' | 'deviceBound' | 'noDevice' | 'todayLabel' | 'agentsPrefix'
  | 'invalidEmail' | 'pendingSuffix';

export type LicenseStringTable = Record<LicenseStringKey, string>;

const LICENSE_EN: LicenseStringTable = {
  sectionTitle: 'Licenses — Client Delivery (v2)',
  sectionIntro: 'Locked client builds are controlled by device-bound licenses (1 license = 1 device). BYOC-only — clients bring their own free API keys.',
  loading: 'Loading licenses…',
  saved: 'Saved.',
  issueHeading: 'Issue a license',
  emailLabel: 'Client email',
  emailPlaceholder: 'client@example.com',
  planLabel: 'Plan',
  deviceLabel: 'Device label (optional)',
  devicePlaceholder: 'e.g. Client laptop',
  dailyLimitLabel: 'Daily limit (blank = plan default)',
  agentsLegend: 'Agents for this license',
  issueButton: 'Issue license',
  licensesHeading: 'Licenses',
  noLicenses: 'No licenses issued yet.',
  deactivationHeading: 'Deactivation requests',
  deactivationNote: 'Moving a license to another device needs admin approval — a request alone deactivates nothing.',
  noRequests: 'No deactivation requests.',
  settingsHeading: 'License settings',
  graceLabel: 'Grace period (hours) — while the license server is unreachable, the agent keeps running for this long',
  defaultAgentsLegend: 'Default agents for new licenses',
  saveSettingsButton: 'Save license settings',
  saveLimitButton: 'Save limit',
  pause: 'Pause',
  unpause: 'Unpause',
  block: 'Block',
  unblock: 'Unblock',
  deactivate: 'Deactivate',
  reactivate: 'Reactivate',
  approve: 'Approve',
  deny: 'Deny',
  keyOnceNote: 'License key (show ONCE — it will never be shown again):',
  deviceBound: 'device bound',
  noDevice: 'no device yet',
  todayLabel: 'today',
  agentsPrefix: 'agents:',
  invalidEmail: 'A valid client email is required.',
  pendingSuffix: 'pending',
};

const LICENSE_UR: LicenseStringTable = {
  sectionTitle: 'لائسنس — کلائنٹ ڈیلیوری (v2)',
  sectionIntro: 'لاک شدہ کلائنٹ بلڈز ڈیوائس سے بندھے لائسنسوں سے کنٹرول ہوتے ہیں (1 لائسنس = 1 ڈیوائس)۔ صرف BYOC — کلائنٹ اپنی مفت API کیز خود لاتا ہے۔',
  loading: 'لائسنس لوڈ ہو رہے ہیں…',
  saved: 'محفوظ ہو گیا۔',
  issueHeading: 'لائسنس جاری کریں',
  emailLabel: 'کلائنٹ ای میل',
  emailPlaceholder: 'client@example.com',
  planLabel: 'پلان',
  deviceLabel: 'ڈیوائس لیبل (اختیاری)',
  devicePlaceholder: 'مثلاً کلائنٹ کا لیپ ٹاپ',
  dailyLimitLabel: 'روزانہ حد (خالی = پلان ڈیفالٹ)',
  agentsLegend: 'اس لائسنس کے ایجنٹس',
  issueButton: 'لائسنس جاری کریں',
  licensesHeading: 'لائسنس',
  noLicenses: 'ابھی کوئی لائسنس جاری نہیں ہوا۔',
  deactivationHeading: 'ڈی ایکٹیویشن درخواستیں',
  deactivationNote: 'لائسنس دوسری ڈیوائس پر منتقل کرنے کے لیے ایڈمن کی منظوری ضروری ہے — درخواست سے کچھ ڈی ایکٹیویٹ نہیں ہوتا۔',
  noRequests: 'کوئی ڈی ایکٹیویشن درخواست نہیں۔',
  settingsHeading: 'لائسنس سیٹنگز',
  graceLabel: 'گریس پیریڈ (گھنٹے) — لائسنس سرور سے رابطہ نہ ہو تو ایجنٹ اتنی دیر چلتا رہے گا',
  defaultAgentsLegend: 'نئے لائسنسوں کے ڈیفالٹ ایجنٹس',
  saveSettingsButton: 'لائسنس سیٹنگز محفوظ کریں',
  saveLimitButton: 'حد محفوظ کریں',
  pause: 'روکیں',
  unpause: 'بحال کریں',
  block: 'بلاک کریں',
  unblock: 'ان بلاک کریں',
  deactivate: 'ڈی ایکٹیویٹ کریں',
  reactivate: 'دوبارہ ایکٹیویٹ کریں',
  approve: 'منظور کریں',
  deny: 'مسترد کریں',
  keyOnceNote: 'لائسنس کی (صرف ایک بار دکھائیں — دوبارہ کبھی نہیں دکھائی جائے گی):',
  deviceBound: 'ڈیوائس سے بندھا ہوا',
  noDevice: 'ابھی کوئی ڈیوائس نہیں',
  todayLabel: 'آج',
  agentsPrefix: 'ایجنٹس:',
  invalidEmail: 'ایک درست کلائنٹ ای میل ضروری ہے۔',
  pendingSuffix: 'زیر التوا',
};

const LICENSE_UR_ROMAN: LicenseStringTable = {
  sectionTitle: 'Licenses — Client Delivery (v2)',
  sectionIntro: 'Locked client builds device-bound licenses se control hote hain (1 license = 1 device). BYOC-only — client apni free API keys khud laata hai; koi managed-keys tier nahi. Honest limit: client-side build kabhi 100% unhackable nahi ho sakti — protection compiled + obfuscated + encrypted + license-bound hai.',
  loading: 'Licenses load ho rahe hain…',
  saved: 'Save ho gaya.',
  issueHeading: 'License issue karein',
  emailLabel: 'Client email',
  emailPlaceholder: 'client@example.com',
  planLabel: 'Plan',
  deviceLabel: 'Device label (optional)',
  devicePlaceholder: 'e.g. Client laptop',
  dailyLimitLabel: 'Daily limit (blank = plan default)',
  agentsLegend: 'Is license ke agents',
  issueButton: 'License issue karein',
  licensesHeading: 'Licenses',
  noLicenses: 'Abhi koi license issue nahi hua.',
  deactivationHeading: 'Deactivation requests',
  deactivationNote: 'License dusri device par move karne ke liye admin ki approval zaroori hai — request se kuch deactivate nahi hota.',
  noRequests: 'Koi deactivation request nahi.',
  settingsHeading: 'License settings',
  graceLabel: 'Grace period (hours) — license server se rabta na ho to agent itni der chalta rahe ga',
  defaultAgentsLegend: 'Naye licenses ke default agents',
  saveSettingsButton: 'License settings save karein',
  saveLimitButton: 'Limit save karein',
  pause: 'Pause karein',
  unpause: 'Unpause karein',
  block: 'Block karein',
  unblock: 'Unblock karein',
  deactivate: 'Deactivate karein',
  reactivate: 'Dobara activate karein',
  approve: 'Approve karein',
  deny: 'Deny karein',
  keyOnceNote: 'License key (sirf EK baar dikhayen — dobara kabhi nahi dikhayi jayegi):',
  deviceBound: 'device bound',
  noDevice: 'abhi koi device nahi',
  todayLabel: 'aaj',
  agentsPrefix: 'agents:',
  invalidEmail: 'Ek valid client email zaroori hai.',
  pendingSuffix: 'pending',
};

const LICENSE_PA: LicenseStringTable = {
  sectionTitle: 'Licenses — Client Delivery (v2)',
  sectionIntro: 'Locked client builds device-bound licenses naal control hunde ne (1 license = 1 device). BYOC-only — client apni free API keys khud le ke aunda hai; koi managed-keys tier nahi. Honest limit: client-side build kadey 100% unhackable nahi ho sakdi — protection compiled + obfuscated + encrypted + license-bound hai.',
  loading: 'Licenses load ho rahe ne…',
  saved: 'Save ho gaya.',
  issueHeading: 'License issue karo',
  emailLabel: 'Client email',
  emailPlaceholder: 'client@example.com',
  planLabel: 'Plan',
  deviceLabel: 'Device label (optional)',
  devicePlaceholder: 'e.g. Client laptop',
  dailyLimitLabel: 'Daily limit (blank = plan default)',
  agentsLegend: 'Is license de agents',
  issueButton: 'License issue karo',
  licensesHeading: 'Licenses',
  noLicenses: 'Hale tak koi license issue nahi hoya.',
  deactivationHeading: 'Deactivation requests',
  deactivationNote: 'License duji device te move karan layi admin di approval zaroori hai — request naal kuch deactivate nahi hunda.',
  noRequests: 'Koi deactivation request nahi.',
  settingsHeading: 'License settings',
  graceLabel: 'Grace period (hours) — license server naal rabta na howe taan agent inni der chalda rahega',
  defaultAgentsLegend: 'Nawe licenses de default agents',
  saveSettingsButton: 'License settings save karo',
  saveLimitButton: 'Limit save karo',
  pause: 'Pause karo',
  unpause: 'Unpause karo',
  block: 'Block karo',
  unblock: 'Unblock karo',
  deactivate: 'Deactivate karo',
  reactivate: 'Dobara activate karo',
  approve: 'Approve karo',
  deny: 'Deny karo',
  keyOnceNote: 'License key (sirf IK vaari dikhao — dobara kadey nahi dikhayi jayegi):',
  deviceBound: 'device bound',
  noDevice: 'hale koi device nahi',
  todayLabel: 'ajj',
  agentsPrefix: 'agents:',
  invalidEmail: 'Ik valid client email zaroori hai.',
  pendingSuffix: 'pending',
};

const LICENSE_HI: LicenseStringTable = {
  sectionTitle: 'Licenses — Client Delivery (v2)',
  sectionIntro: 'Locked client builds device-bound licenses se control hote hain (1 license = 1 device). BYOC-only — client apni free API keys khud laata hai; koi managed-keys tier nahi. Honest limit: client-side build kabhi 100% unhackable nahi ho sakta — protection compiled + obfuscated + encrypted + license-bound hai.',
  loading: 'Licenses load ho rahe hain…',
  saved: 'Save ho gaya.',
  issueHeading: 'License issue karein',
  emailLabel: 'Client email',
  emailPlaceholder: 'client@example.com',
  planLabel: 'Plan',
  deviceLabel: 'Device label (optional)',
  devicePlaceholder: 'e.g. Client laptop',
  dailyLimitLabel: 'Daily limit (blank = plan default)',
  agentsLegend: 'Is license ke agents',
  issueButton: 'License issue karein',
  licensesHeading: 'Licenses',
  noLicenses: 'Abhi koi license issue nahi hua.',
  deactivationHeading: 'Deactivation requests',
  deactivationNote: 'License dusri device par move karne ke liye admin ki approval zaroori hai — request se kuch deactivate nahi hota.',
  noRequests: 'Koi deactivation request nahi.',
  settingsHeading: 'License settings',
  graceLabel: 'Grace period (hours) — license server se sampark na ho to agent itni der chalta rahega',
  defaultAgentsLegend: 'Naye licenses ke default agents',
  saveSettingsButton: 'License settings save karein',
  saveLimitButton: 'Limit save karein',
  pause: 'Pause karein',
  unpause: 'Unpause karein',
  block: 'Block karein',
  unblock: 'Unblock karein',
  deactivate: 'Deactivate karein',
  reactivate: 'Dobara activate karein',
  approve: 'Approve karein',
  deny: 'Deny karein',
  keyOnceNote: 'License key (sirf EK baar dikhayen — dobara kabhi nahi dikhayi jayegi):',
  deviceBound: 'device bound',
  noDevice: 'abhi koi device nahi',
  todayLabel: 'aaj',
  agentsPrefix: 'agents:',
  invalidEmail: 'Ek valid client email zaroori hai.',
  pendingSuffix: 'pending',
};

const LICENSE_AR: LicenseStringTable = {
  sectionTitle: 'التراخيص — تسليم العميل (v2)',
  sectionIntro: 'يتم التحكم في نسخ العميل المقفلة عبر تراخيص مرتبطة بالجهاز (ترخيص واحد = جهاز واحد). BYOC فقط — يجلب العميل مفاتيح API المجانية الخاصة به؛ لا توجد فئة مفاتيح مُدارة. حد صادق: لا يمكن أن يكون بناء جانب العميل غير قابل للاختراق بنسبة 100% أبدًا — الحماية مترجمة + مشوشة + مشفرة + مرتبطة بالترخيص.',
  loading: 'جارٍ تحميل التراخيص…',
  saved: 'تم الحفظ.',
  issueHeading: 'إصدار ترخيص',
  emailLabel: 'البريد الإلكتروني للعميل',
  emailPlaceholder: 'client@example.com',
  planLabel: 'الخطة',
  deviceLabel: 'تسمية الجهاز (اختياري)',
  devicePlaceholder: 'مثال: حاسوب العميل المحمول',
  dailyLimitLabel: 'الحد اليومي (فارغ = افتراضي الخطة)',
  agentsLegend: 'وكلاء هذا الترخيص',
  issueButton: 'إصدار الترخيص',
  licensesHeading: 'التراخيص',
  noLicenses: 'لم يتم إصدار أي ترخيص بعد.',
  deactivationHeading: 'طلبات إلغاء التفعيل',
  deactivationNote: 'يتطلب نقل الترخيص إلى جهاز آخر موافقة المسؤول — الطلب وحده لا يلغي تفعيل أي شيء.',
  noRequests: 'لا توجد طلبات إلغاء تفعيل.',
  settingsHeading: 'إعدادات الترخيص',
  graceLabel: 'فترة السماح (بالساعات) — أثناء تعذر الوصول إلى خادم التراخيص، يستمر الوكيل في العمل لهذه المدة',
  defaultAgentsLegend: 'الوكلاء الافتراضيون للتراخيص الجديدة',
  saveSettingsButton: 'حفظ إعدادات الترخيص',
  saveLimitButton: 'حفظ الحد',
  pause: 'إيقاف مؤقت',
  unpause: 'استئناف',
  block: 'حظر',
  unblock: 'إلغاء الحظر',
  deactivate: 'إلغاء التفعيل',
  reactivate: 'إعادة التفعيل',
  approve: 'موافقة',
  deny: 'رفض',
  keyOnceNote: 'مفتاح الترخيص (يُعرض مرة واحدة فقط — لن يُعرض مرة أخرى أبدًا):',
  deviceBound: 'مرتبط بالجهاز',
  noDevice: 'لا يوجد جهاز بعد',
  todayLabel: 'اليوم',
  agentsPrefix: 'الوكلاء:',
  invalidEmail: 'مطلوب بريد إلكتروني صحيح للعميل.',
  pendingSuffix: 'قيد الانتظار',
};

const LICENSE_IT: LicenseStringTable = {
  sectionTitle: 'Licenze — Consegna cliente (v2)',
  sectionIntro: 'Le build bloccate per i clienti sono controllate da licenze legate al dispositivo (1 licenza = 1 dispositivo). Solo BYOC — il cliente porta le proprie chiavi API gratuite; nessun piano con chiavi gestite. Limite onesto: una build lato client non può mai essere inattaccabile al 100% — la protezione è compilata + offuscata + crittografata + legata alla licenza.',
  loading: 'Caricamento licenze…',
  saved: 'Salvato.',
  issueHeading: 'Emetti una licenza',
  emailLabel: 'Email del cliente',
  emailPlaceholder: 'client@example.com',
  planLabel: 'Piano',
  deviceLabel: 'Etichetta dispositivo (facoltativo)',
  devicePlaceholder: 'es. Laptop del cliente',
  dailyLimitLabel: 'Limite giornaliero (vuoto = predefinito del piano)',
  agentsLegend: 'Agenti per questa licenza',
  issueButton: 'Emetti licenza',
  licensesHeading: 'Licenze',
  noLicenses: 'Ancora nessuna licenza emessa.',
  deactivationHeading: 'Richieste di disattivazione',
  deactivationNote: 'Spostare una licenza su un altro dispositivo richiede l’approvazione dell’amministratore — la sola richiesta non disattiva nulla.',
  noRequests: 'Nessuna richiesta di disattivazione.',
  settingsHeading: 'Impostazioni licenza',
  graceLabel: 'Periodo di tolleranza (ore) — mentre il server licenze non è raggiungibile, l’agente continua a funzionare per questo tempo',
  defaultAgentsLegend: 'Agenti predefiniti per le nuove licenze',
  saveSettingsButton: 'Salva impostazioni licenza',
  saveLimitButton: 'Salva limite',
  pause: 'Metti in pausa',
  unpause: 'Riprendi',
  block: 'Blocca',
  unblock: 'Sblocca',
  deactivate: 'Disattiva',
  reactivate: 'Riattiva',
  approve: 'Approva',
  deny: 'Rifiuta',
  keyOnceNote: 'Chiave di licenza (mostrata UNA sola volta — non verrà mai più mostrata):',
  deviceBound: 'legata al dispositivo',
  noDevice: 'ancora nessun dispositivo',
  todayLabel: 'oggi',
  agentsPrefix: 'agenti:',
  invalidEmail: 'È richiesto un indirizzo email valido del cliente.',
  pendingSuffix: 'in attesa',
};

export const LICENSE_STRING_TABLES: Record<LicenseLangVariant, LicenseStringTable> = {
  en: LICENSE_EN,
  ur: LICENSE_UR,
  'ur-roman': LICENSE_UR_ROMAN,
  pa: LICENSE_PA,
  hi: LICENSE_HI,
  ar: LICENSE_AR,
  it: LICENSE_IT,
};

export const LICENSE_LANG_VARIANTS: LicenseLangVariant[] = [
  'en', 'ur', 'ur-roman', 'pa', 'hi', 'ar', 'it',
];

/** All keys — the completeness test asserts every variant has every key. */
export const LICENSE_STRING_KEYS: LicenseStringKey[] = [
  'sectionTitle', 'sectionIntro', 'loading', 'saved',
  'issueHeading', 'emailLabel', 'emailPlaceholder', 'planLabel',
  'deviceLabel', 'devicePlaceholder', 'dailyLimitLabel', 'agentsLegend',
  'issueButton', 'licensesHeading', 'noLicenses',
  'deactivationHeading', 'deactivationNote', 'noRequests',
  'settingsHeading', 'graceLabel', 'defaultAgentsLegend', 'saveSettingsButton',
  'saveLimitButton', 'pause', 'unpause', 'block', 'unblock',
  'deactivate', 'reactivate', 'approve', 'deny',
  'keyOnceNote', 'deviceBound', 'noDevice', 'todayLabel', 'agentsPrefix',
  'invalidEmail', 'pendingSuffix',
];

/**
 * One license admin string in the admin's language. Falls back to EN
 * when a variant table lacks the key (never a crash, never empty).
 */
export function getLicenseString(lang: LicenseLangVariant, key: LicenseStringKey): string {
  const table = LICENSE_STRING_TABLES[lang] ?? LICENSE_EN;
  return table[key] ?? LICENSE_EN[key];
}

export interface LicenseAdminSectionProps extends SectionProps {
  /** Language variant for all admin text. Default 'en'. */
  lang?: LicenseLangVariant;
}

export function LicenseAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false, lang = 'en' }: LicenseAdminSectionProps) {
  const t = (key: LicenseStringKey) => getLicenseString(lang, key);
  const [licenses, setLicenses] = useState<LicenseAdminRow[]>([]);
  const [requests, setRequests] = useState<DeactivationRequestRow[]>([]);
  const [graceHours, setGraceHours] = useState<number>(72);
  const [defaultAgents, setDefaultAgents] = useState<string[]>(['sales', 'research', 'marketing', 'customer-support']);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [issuedKey, setIssuedKey] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [planId, setPlanId] = useState('basic');
  const [deviceLabel, setDeviceLabel] = useState('');
  const [dailyLimit, setDailyLimit] = useState<number | ''>('');
  const [issueAgents, setIssueAgents] = useState<string[]>(['sales', 'research', 'marketing', 'customer-support']);

  const [limitEdits, setLimitEdits] = useState<Record<string, number | ''>>({});

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const [licRes, reqRes, setRes] = await Promise.all([
        doFetch(`${baseUrl}/admin/licenses`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/licenses/deactivation-requests`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/license-settings`, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const licBody = await readBody(licRes);
      const reqBody = await readBody(reqRes);
      const setBody = await readBody(setRes);
      if (!licRes.ok || licBody?.error) {
        setError(licBody?.error?.message ?? `Licenses load nahi ho sakay (server answered ${licRes.status}).`);
      } else {
        setLicenses(Array.isArray(licBody?.licenses) ? licBody.licenses : []);
      }
      if (reqRes.ok && Array.isArray(reqBody?.requests)) setRequests(reqBody.requests);
      if (setRes.ok && typeof setBody?.graceHours === 'number') {
        setGraceHours(setBody.graceHours);
        if (Array.isArray(setBody?.defaultAgents)) setDefaultAgents(setBody.defaultAgents);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function callApi(path: string, method: string, body?: unknown): Promise<{ ok: boolean; body: any; status: number }> {
    const doFetch = fetchFn ?? fetch;
    const res = await doFetch(`${baseUrl}${path}`, {
      method,
      headers: authHeaders(csrfToken, method),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const parsed = await readBody(res);
    return { ok: res.ok && !parsed?.error, body: parsed, status: res.status };
  }

  async function issue() {
    setError(null);
    setSaved(false);
    setIssuedKey(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t('invalidEmail'));
      return;
    }
    try {
      const { ok: okRes, body } = await callApi('/admin/licenses', 'POST', {
        email: email.trim(),
        planId,
        deviceLabel: deviceLabel.trim() || null,
        dailyLimit: dailyLimit === '' ? null : dailyLimit,
        agents: issueAgents,
      });
      if (!okRes) {
        setError(body?.error?.message ?? 'License issue nahi ho saki.');
        return;
      }
      setIssuedKey(body?.licenseKey ?? null);
      setSaved(true);
      setEmail('');
      setDeviceLabel('');
      setDailyLimit('');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function statusAction(id: string, action: string) {
    setError(null);
    try {
      const { ok: okRes, body } = await callApi(`/admin/licenses/${id}/${action}`, 'POST');
      if (!okRes) {
        setError(body?.error?.message ?? `License ${action} nahi ho saki.`);
        return;
      }
      setLicenses((prev) => prev.map((l) => (l.id === id ? { ...l, status: body?.license?.status ?? l.status } : l)));
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function saveLimit(id: string) {
    setError(null);
    const value = limitEdits[id];
    if (value === undefined) return;
    try {
      const { ok: okRes, body } = await callApi(`/admin/licenses/${id}/limit`, 'PUT', { dailyLimit: value === '' ? null : value });
      if (!okRes) {
        setError(body?.error?.message ?? 'Limit save nahi ho saki.');
        return;
      }
      setLicenses((prev) => prev.map((l) => (l.id === id ? { ...l, dailyLimit: body?.license?.dailyLimit ?? l.dailyLimit } : l)));
      setSaved(true);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function decideRequest(id: string, approve: boolean) {
    setError(null);
    try {
      const { ok: okRes, body } = await callApi(`/admin/licenses/deactivation-requests/${id}/${approve ? 'approve' : 'deny'}`, 'POST');
      if (!okRes) {
        setError(body?.error?.message ?? 'Request decide nahi ho saki.');
        return;
      }
      setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: body?.request?.status ?? r.status } : r)));
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  async function saveSettings() {
    setError(null);
    setSaved(false);
    try {
      const { ok: okRes, body } = await callApi('/admin/license-settings', 'PUT', { graceHours, defaultAgents });
      if (!okRes) {
        setError(body?.error?.message ?? 'License settings save nahi ho sakay.');
        return;
      }
      setGraceHours(body?.graceHours ?? graceHours);
      setSaved(true);
    } catch {
      setError(BACKEND_UNAVAILABLE);
    }
  }

  function toggleAgent(list: string[], id: string, set: (v: string[]) => void) {
    set(list.includes(id) ? list.filter((a) => a !== id) : [...list, id]);
  }

  const pendingRequests = requests.filter((r) => r.status === 'pending');

  return (
    <section className="admin-section" aria-label="License management">
      <h2>{t('sectionTitle')}</h2>
      <p>{t('sectionIntro')}</p>
      {loading && <p>{t('loading')}</p>}
      {error && <p role="alert">{error}</p>}
      {saved && <p>{t('saved')}</p>}
      {issuedKey && (
        <p role="status">
          {t('keyOnceNote')} <strong>{issuedKey}</strong>
        </p>
      )}

      <h3>{t('issueHeading')}</h3>
      <label>
        {t('emailLabel')}
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('emailPlaceholder')} />
      </label>
      <label>
        {t('planLabel')}
        <select value={planId} onChange={(e) => setPlanId(e.target.value)}>
          {LICENSE_PLAN_OPTIONS.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
      </label>
      <label>
        {t('deviceLabel')}
        <input type="text" value={deviceLabel} onChange={(e) => setDeviceLabel(e.target.value)} placeholder={t('devicePlaceholder')} />
      </label>
      <label>
        {t('dailyLimitLabel')}
        <input
          type="number"
          min={0}
          max={10000}
          value={dailyLimit}
          onChange={(e) => setDailyLimit(e.target.value === '' ? '' : Number(e.target.value))}
        />
      </label>
      <fieldset>
        <legend>{t('agentsLegend')}</legend>
        {LICENSE_AGENT_OPTIONS.map((a) => (
          <label key={a.id}>
            <input
              type="checkbox"
              checked={issueAgents.includes(a.id)}
              onChange={() => toggleAgent(issueAgents, a.id, setIssueAgents)}
            />
            {a.label}
          </label>
        ))}
      </fieldset>
      <button type="button" onClick={() => void issue()}>{t('issueButton')}</button>

      <h3>{t('licensesHeading')} ({licenses.length})</h3>
      {licenses.length === 0 && !loading && <p>{t('noLicenses')}</p>}
      <ul>
        {licenses.map((l) => (
          <li key={l.id}>
            <strong>{l.clientEmail}</strong> — {l.planId} (${l.planPriceUsd ?? '?'}/month) — {l.status}
            {' — '}key {l.keyHint}
            {l.deviceBound ? ` — ${t('deviceBound')}` : ` — ${t('noDevice')}`}
            {typeof l.usageToday === 'number' && typeof l.dailyLimit === 'number'
              ? ` — ${t('todayLabel')} ${l.usageToday}/${l.dailyLimit}`
              : ''}
            {` — ${t('agentsPrefix')} ${l.agents.join(', ') || 'none'}`}
            <div>
              <label>
                {t('dailyLimitLabel')}
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={limitEdits[l.id] ?? (l.perLicenseDailyLimit ?? '')}
                  onChange={(e) => setLimitEdits((prev) => ({ ...prev, [l.id]: e.target.value === '' ? '' : Number(e.target.value) }))}
                />
              </label>
              <button type="button" onClick={() => void saveLimit(l.id)}>{t('saveLimitButton')}</button>
              {l.status === 'active' && <button type="button" onClick={() => void statusAction(l.id, 'pause')}>{t('pause')}</button>}
              {l.status === 'paused' && <button type="button" onClick={() => void statusAction(l.id, 'unpause')}>{t('unpause')}</button>}
              {l.status === 'active' && <button type="button" onClick={() => void statusAction(l.id, 'block')}>{t('block')}</button>}
              {l.status === 'blocked' && <button type="button" onClick={() => void statusAction(l.id, 'unblock')}>{t('unblock')}</button>}
              {l.status !== 'deactivated' && <button type="button" onClick={() => void statusAction(l.id, 'deactivate')}>{t('deactivate')}</button>}
              {l.status === 'deactivated' && <button type="button" onClick={() => void statusAction(l.id, 'reactivate')}>{t('reactivate')}</button>}
            </div>
          </li>
        ))}
      </ul>

      <h3>{t('deactivationHeading')} ({pendingRequests.length} {t('pendingSuffix')})</h3>
      <p>{t('deactivationNote')}</p>
      {requests.length === 0 && <p>{t('noRequests')}</p>}
      <ul>
        {requests.map((r) => (
          <li key={r.id}>
            {r.licenseId} — {r.status}
            {r.reason ? ` — ${r.reason}` : ''}
            {r.status === 'pending' && (
              <>
                <button type="button" onClick={() => void decideRequest(r.id, true)}>{t('approve')}</button>
                <button type="button" onClick={() => void decideRequest(r.id, false)}>{t('deny')}</button>
              </>
            )}
          </li>
        ))}
      </ul>

      <h3>{t('settingsHeading')}</h3>
      <label>
        {t('graceLabel')}
        <input
          type="number"
          min={1}
          max={720}
          value={graceHours}
          onChange={(e) => setGraceHours(Number(e.target.value))}
        />
      </label>
      <fieldset>
        <legend>{t('defaultAgentsLegend')}</legend>
        {LICENSE_AGENT_OPTIONS.map((a) => (
          <label key={a.id}>
            <input
              type="checkbox"
              checked={defaultAgents.includes(a.id)}
              onChange={() => toggleAgent(defaultAgents, a.id, setDefaultAgents)}
            />
            {a.label}
          </label>
        ))}
      </fieldset>
      <button type="button" onClick={() => void saveSettings()}>{t('saveSettingsButton')}</button>
    </section>
  );
}

export default LicenseAdminSection;
