// @ts-nocheck
/**
 * WhatsApp Messages status panel (§AC-D, 19 Nov 2026).
 *
 * Shows the WhatsApp-message-reading state honestly: notification
 * access on/off (Android Settings grant), in-app consent on/off,
 * pending (captured, unsynced) count, synced message total, and the
 * last successful sync time. A "Sync now" button uploads the APK's
 * pending WhatsApp notifications to the EXISTING POST
 * /api/v1/messages/sync (consent: true) — web-only builds have no
 * queue and say so.
 *
 * HONEST BOUNDARY (binding): the web CANNOT read WhatsApp; there is
 * NO third-party WhatsApp message-reading API; full chat history can
 * NEVER be read — only notifications the APK saw (with permission +
 * consent) and synced. Without access/consent/synced data the panel
 * says so and NEVER invents a message.
 *
 * Mounting is the coordinator's step (docs/ac-integration-d.md §4) —
 * this component is not mounted anywhere yet.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  fetchMessagesStatus,
  getWhatsAppNotificationState,
  openNotificationAccessSettings,
  resolveReplyLanguage,
  setWhatsAppMessageConsentNative,
  syncPendingWhatsAppMessages,
  type MessagesStatusBody,
  type ReplyLanguage,
  type WhatsAppNativePort,
  type WhatsAppNotificationState,
} from '../modules/whatsapp-message-sync';

export interface WhatsAppMessagesStatusProps {
  baseUrl?: string;
  /** Test seam: fetch implementation. Defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Test seam: native port. Defaults to the real Capacitor plugin (null on web). */
  native?: WhatsAppNativePort | null;
  /** Test seam: skip the initial load (render the shell only). */
  skipInitialLoad?: boolean;
  /** Test seam: CSRF token for the sync POST. */
  csrfToken?: string | null;
  /** Panel language (7 tables); defaults to Roman Urdu. */
  language?: string;
  variant?: string;
}

/** Panel labels in all seven language tables (same set as replies.ts). */
interface PanelLabels {
  heading: string;
  intro: string;
  webNote: string;
  access: string;
  consent: string;
  pending: string;
  synced: string;
  serverPermission: string;
  lastSync: string;
  on: string;
  off: string;
  granted: string;
  notGranted: string;
  never: string;
  consentGive: string;
  consentWithdraw: string;
  openSettings: string;
  syncNow: string;
  syncing: string;
}

const PANEL_LABELS: Record<ReplyLanguage, PanelLabels> = {
  en: {
    heading: 'WhatsApp Messages',
    intro: 'Only the WhatsApp notifications the APK saw with your permission are shown — never full chat history. The web cannot read WhatsApp; there is no third-party WhatsApp message-reading API.',
    webNote: 'This is the web build — WhatsApp notifications are only captured in the Android app (APK).',
    access: 'Notification access', consent: 'Consent', pending: 'Pending (captured, unsynced)',
    synced: 'Synced messages', serverPermission: 'Server WhatsApp permission', lastSync: 'Last sync',
    on: 'On', off: 'Off', granted: 'Granted', notGranted: 'Not granted', never: 'Never',
    consentGive: 'Give consent', consentWithdraw: 'Withdraw consent',
    openSettings: 'Open notification access settings', syncNow: 'Sync now', syncing: 'Syncing…',
  },
  'ur-roman': {
    heading: 'WhatsApp Messages',
    intro: 'Sirf woh WhatsApp notifications dikhti hain jo APK ne aap ki ijazat se dekhi hon — poori chat history kabhi nahi. Web WhatsApp nahi parh sakta; koi third-party WhatsApp message-reading API nahi hai.',
    webNote: 'Ye web build hai — WhatsApp notifications sirf Android app (APK) mein capture hoti hain.',
    access: 'Notification access', consent: 'Consent', pending: 'Pending (captured, unsynced)',
    synced: 'Synced messages', serverPermission: 'Server WhatsApp permission', lastSync: 'Last sync',
    on: 'On', off: 'Off', granted: 'Granted', notGranted: 'Not granted', never: 'Never',
    consentGive: 'Consent dein', consentWithdraw: 'Consent wapas lein',
    openSettings: 'Notification access settings kholein', syncNow: 'Sync now', syncing: 'Sync ho raha hai…',
  },
  ur: {
    heading: 'واٹس ایپ میسجز',
    intro: 'صرف وہ واٹس ایپ نوٹیفکیشنز دکھتی ہیں جو APK نے آپ کی اجازت سے دیکھی ہوں — پوری چیٹ ہسٹری کبھی نہیں۔ ویب واٹس ایپ نہیں پڑھ سکتا؛ کوئی تھرڈ پارٹی واٹس ایپ میسج ریڈنگ API نہیں ہے۔',
    webNote: 'یہ ویب بلڈ ہے — واٹس ایپ نوٹیفکیشنز صرف اینڈرائیڈ ایپ (APK) میں کیپچر ہوتی ہیں۔',
    access: 'نوٹیفکیشن رسائی', consent: 'رضامندی', pending: 'زیر التوا (کیپچر شدہ، غیر سنک شدہ)',
    synced: 'سنک شدہ میسجز', serverPermission: 'سرور واٹس ایپ اجازت', lastSync: 'آخری سنک',
    on: 'آن', off: 'آف', granted: 'منظور شدہ', notGranted: 'منظور نہیں', never: 'کبھی نہیں',
    consentGive: 'رضامندی دیں', consentWithdraw: 'رضامندی واپس لیں',
    openSettings: 'نوٹیفکیشن رسائی سیٹنگز کھولیں', syncNow: 'ابھی سنک کریں', syncing: 'سنک ہو رہا ہے…',
  },
  pa: {
    heading: 'WhatsApp Messages',
    intro: 'Sirf oh WhatsApp notifications dikhdiyan ne jo APK ne tuhadi ijazat naal dekhiyan hon — poori chat history kadey nahi. Web WhatsApp nahi parh sakda; koi third-party WhatsApp message-reading API nahi hai.',
    webNote: 'Eh web build hai — WhatsApp notifications sirf Android app (APK) vich capture hundiyan ne.',
    access: 'Notification access', consent: 'Consent', pending: 'Pending (captured, unsynced)',
    synced: 'Synced messages', serverPermission: 'Server WhatsApp permission', lastSync: 'Last sync',
    on: 'On', off: 'Off', granted: 'Granted', notGranted: 'Not granted', never: 'Never',
    consentGive: 'Consent deyo', consentWithdraw: 'Consent wapas leyo',
    openSettings: 'Notification access settings kholo', syncNow: 'Sync now', syncing: 'Sync ho reha hai…',
  },
  hi: {
    heading: 'WhatsApp Messages',
    intro: 'Sirf woh WhatsApp notifications dikhti hain jo APK ne aap ki ijazat se dekhi hon — poori chat history kabhi nahi. Web WhatsApp nahi parh sakta; koi third-party WhatsApp message-reading API nahi hai.',
    webNote: 'Ye web build hai — WhatsApp notifications sirf Android app (APK) mein capture hoti hain.',
    access: 'Notification access', consent: 'Consent', pending: 'Pending (captured, unsynced)',
    synced: 'Synced messages', serverPermission: 'Server WhatsApp permission', lastSync: 'Last sync',
    on: 'On', off: 'Off', granted: 'Granted', notGranted: 'Not granted', never: 'Never',
    consentGive: 'Consent dein', consentWithdraw: 'Consent wapas lein',
    openSettings: 'Notification access settings kholein', syncNow: 'Sync now', syncing: 'Sync ho raha hai…',
  },
  ar: {
    heading: 'رسائل واتساب',
    intro: 'لا تظهر هنا إلا إشعارات واتساب التي رآها التطبيق بإذنك — وليس سجل المحادثة الكامل أبدًا. الويب لا يستطيع قراءة واتساب؛ ولا توجد واجهة برمجية خارجية لقراءة رسائل واتساب.',
    webNote: 'هذه نسخة الويب — يتم التقاط إشعارات واتساب في تطبيق أندرويد (APK) فقط.',
    access: 'الوصول إلى الإشعارات', consent: 'الموافقة', pending: 'معلّقة (ملتقطة، غير متزامنة)',
    synced: 'الرسائل المتزامنة', serverPermission: 'إذن واتساب على الخادم', lastSync: 'آخر مزامنة',
    on: 'مفعّل', off: 'متوقف', granted: 'ممنوح', notGranted: 'غير ممنوح', never: 'أبدًا',
    consentGive: 'امنح الموافقة', consentWithdraw: 'اسحب الموافقة',
    openSettings: 'افتح إعدادات الوصول إلى الإشعارات', syncNow: 'زامن الآن', syncing: 'جارٍ المزامنة…',
  },
  it: {
    heading: 'Messaggi WhatsApp',
    intro: 'Vengono mostrate solo le notifiche WhatsApp viste dall\u2019app con il tuo permesso — mai l\u2019intera cronologia chat. Il web non può leggere WhatsApp; non esiste un\u2019API di terze parti per leggere i messaggi WhatsApp.',
    webNote: 'Questa è la versione web — le notifiche WhatsApp vengono acquisite solo nell\u2019app Android (APK).',
    access: 'Accesso alle notifiche', consent: 'Consenso', pending: 'In attesa (acquisite, non sincronizzate)',
    synced: 'Messaggi sincronizzati', serverPermission: 'Permesso WhatsApp del server', lastSync: 'Ultima sincronizzazione',
    on: 'Attivo', off: 'Disattivo', granted: 'Concesso', notGranted: 'Non concesso', never: 'Mai',
    consentGive: 'Dai il consenso', consentWithdraw: 'Ritira il consenso',
    openSettings: 'Apri le impostazioni di accesso alle notifiche', syncNow: 'Sincronizza ora', syncing: 'Sincronizzazione…',
  },
};

export const WHATSAPP_LAST_SYNC_KEY = 'ali-ai-voice-agent.whatsapp-last-sync.v1';

function readLastSync(): number | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(WHATSAPP_LAST_SYNC_KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeLastSync(at: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(WHATSAPP_LAST_SYNC_KEY, String(at));
  } catch {
    /* storage blocked — last-sync simply does not persist */
  }
}

export function WhatsAppMessagesStatus({
  baseUrl,
  fetchFn,
  native,
  skipInitialLoad = false,
  csrfToken,
  language = 'ur',
  variant = 'roman',
}: WhatsAppMessagesStatusProps) {
  const labels = PANEL_LABELS[resolveReplyLanguage(language, variant)] ?? PANEL_LABELS['ur-roman'];
  const [state, setState] = useState<WhatsAppNotificationState | null>(null);
  const [status, setStatus] = useState<MessagesStatusBody | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(() => readLastSync());
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const s = await getWhatsAppNotificationState(native);
      setState(s);
    } catch {
      setState(null);
    }
    try {
      const st = await fetchMessagesStatus({ fetchFn, baseUrl });
      setStatus(st);
    } catch {
      setStatus(null);
    }
  }, [fetchFn, baseUrl, native]);

  useEffect(() => {
    if (skipInitialLoad) return;
    void load();
  }, [load, skipInitialLoad]);

  const onToggleConsent = useCallback(async () => {
    const next = !(state?.consentGranted ?? false);
    const ok = await setWhatsAppMessageConsentNative(next, native);
    if (!ok && next) {
      // Web build: no native mirror, but the local flag is set —
      // the panel re-reads state so the tick still shows.
    }
    await load();
  }, [state, native, load]);

  const onOpenSettings = useCallback(async () => {
    await openNotificationAccessSettings(native);
    await load();
  }, [native, load]);

  const onSyncNow = useCallback(async () => {
    setSyncing(true);
    setSyncNote(null);
    const res = await syncPendingWhatsAppMessages({ native, fetchFn, baseUrl, csrfToken, language, variant });
    setSyncNote(res.message);
    if (res.status === 'synced') {
      const at = Date.now();
      writeLastSync(at);
      setLastSync(at);
    }
    setSyncing(false);
    await load();
  }, [native, fetchFn, baseUrl, csrfToken, language, variant, load]);

  const access = state?.notificationAccessGranted ?? false;
  const consent = state?.consentGranted ?? false;
  const nativeAvailable = state?.nativeAvailable ?? false;
  const pending = state?.pendingCount ?? 0;
  const syncedTotal = status?.synced?.messages ?? 0;
  const whatsappPermission = status?.permissions?.whatsapp ?? false;

  return (
    <section aria-label="WhatsApp Messages" data-testid="whatsapp-messages-status">
      <h2>{labels.heading}</h2>
      <p>{labels.intro}</p>
      {!nativeAvailable && (
        <p data-testid="whatsapp-web-note">
          {labels.webNote}
        </p>
      )}
      <dl>
        <div>
          <dt>{labels.access}</dt>
          <dd data-testid="whatsapp-access">{access ? labels.on : labels.off}</dd>
        </div>
        <div>
          <dt>{labels.consent}</dt>
          <dd data-testid="whatsapp-consent">{consent ? labels.on : labels.off}</dd>
        </div>
        <div>
          <dt>{labels.pending}</dt>
          <dd data-testid="whatsapp-pending">{pending}</dd>
        </div>
        <div>
          <dt>{labels.synced}</dt>
          <dd data-testid="whatsapp-synced">{syncedTotal}</dd>
        </div>
        <div>
          <dt>{labels.serverPermission}</dt>
          <dd data-testid="whatsapp-server-permission">{whatsappPermission ? labels.granted : labels.notGranted}</dd>
        </div>
        <div>
          <dt>{labels.lastSync}</dt>
          <dd data-testid="whatsapp-last-sync">
            {lastSync === null ? labels.never : new Date(lastSync).toLocaleString()}
          </dd>
        </div>
      </dl>
      {error && <p role="alert">{error}</p>}
      {syncNote && <p data-testid="whatsapp-sync-note">{syncNote}</p>}
      <div>
        <button type="button" onClick={onToggleConsent} data-testid="whatsapp-consent-toggle">
          {consent ? labels.consentWithdraw : labels.consentGive}
        </button>
        <button type="button" onClick={onOpenSettings} data-testid="whatsapp-open-settings">
          {labels.openSettings}
        </button>
        <button
          type="button"
          onClick={onSyncNow}
          disabled={syncing || !nativeAvailable}
          data-testid="whatsapp-sync-now"
        >
          {syncing ? labels.syncing : labels.syncNow}
        </button>
      </div>
      {status?.whatsappNote && <p data-testid="whatsapp-note">{status.whatsappNote}</p>}
    </section>
  );
}
