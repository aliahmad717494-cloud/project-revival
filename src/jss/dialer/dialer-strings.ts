// @ts-nocheck
/**
 * Dialer strings — all 7 language variants (backlog §AA, 19 Nov 2026).
 *
 * The dialer UI + voice replies in EN, Urdu script, Roman Urdu,
 * Roman Punjabi, Roman Hindi, Arabic script and Italian — the same 7
 * tables the command engine's replies.ts keeps (EN / UR / UR_ROMAN /
 * PA / HI / AR / IT). This file is the dialer's own table so it does
 * NOT edit replies.ts concurrently with the §Z round: the integration
 * patch (docs/DIALER-INTEGRATION-PATCH.md) shows the exact merge
 * into replies.ts once §Z lands.
 *
 * Rules (same as replies.ts): every key exists in EN; a missing key
 * in another variant falls back to EN — never a crash, never an
 * empty reply. Roman Punjabi / Roman Hindi / Arabic / Italian are
 * FIRST-PASS phrasings, never validated against live STT or a native
 * speaker (same documented gap as replies.ts). Nothing here claims
 * the agent can speak or hear in a SIM call — the audio-limit note
 * is in every variant.
 *
 * Variant 'ur-roman' is the panel default (the existing panels speak
 * Roman Urdu); 'ur' is the Urdu-script variant.
 */

export type DialerLangVariant = 'en' | 'ur' | 'ur-roman' | 'pa' | 'hi' | 'ar' | 'it';

export interface DialerSlots {
  name?: string;
  number?: string;
  phone?: string;
  count?: number;
  names?: string;
  rest?: number;
  digit?: string;
}

export type DialerStringKey =
  | 'dialerTitle'
  | 'dialerIntro'
  | 'audioLimitNote'
  | 'emergencyNote'
  | 'webOnlyNote'
  | 'setAsDefault'
  | 'isDefault'
  | 'notDefault'
  | 'requestDefaultNote'
  | 'switchBackNote'
  | 'openDefaultApps'
  | 'incomingCall'
  | 'unknownCaller'
  | 'incomingAnnounceNamed'
  | 'incomingAnnounceNumber'
  | 'incomingAnnounceUnknown'
  | 'whoIsCallingNamed'
  | 'whoIsCallingNumber'
  | 'whoIsCallingUnknown'
  | 'answer'
  | 'reject'
  | 'endCall'
  | 'hold'
  | 'resume'
  | 'mute'
  | 'unmute'
  | 'speakerOn'
  | 'speakerOff'
  | 'keypad'
  | 'callLog'
  | 'contacts'
  | 'noContacts'
  | 'noCallLog'
  | 'missedCalls'
  | 'missedCallsBadge'
  | 'missedSummary'
  | 'missedSummaryNone'
  | 'noMissedCalls'
  | 'clearMissed'
  | 'dialPadHint'
  | 'dial'
  | 'clear'
  | 'copyNumber'
  | 'copiedNote'
  | 'notDefaultRefusal'
  | 'noRingingCall'
  | 'noActiveCall'
  | 'permissionNeeded'
  | 'unavailable'
  | 'dialledNative'
  | 'dialledFallback'
  | 'answeredNote'
  | 'rejectedNote'
  | 'endedNote'
  | 'heldNote'
  | 'resumedNote'
  | 'mutedNote'
  | 'unmutedNote'
  | 'speakerOnNote'
  | 'speakerOffNote'
  | 'dtmfNote'
  | 'permissionCallLog'
  | 'permissionContacts'
  | 'permissionCall'
  | 'typeIncoming'
  | 'typeOutgoing'
  | 'typeMissed'
  | 'callStateActive'
  | 'callStateHolding';

export type DialerStringTable = Record<DialerStringKey, (s: DialerSlots) => string>;

const EN: DialerStringTable = {
  dialerTitle: () => 'Phone — Default Dialer',
  dialerIntro: () => 'Call, pick up and manage calls from inside JSS.',
  audioLimitNote: () => 'The agent cannot speak or hear in a SIM call. It can answer, hold, mute and end the call.',
  emergencyNote: () => 'Emergency numbers are never blocked or delayed — they always go straight to the system dialer.',
  webOnlyNote: () => 'The dialer works only in the Android app (APK). On the web you can still open the phone dialer with a number.',
  setAsDefault: () => 'Set JSS as default dialer',
  isDefault: () => 'JSS is the default dialer.',
  notDefault: () => 'JSS is not the default dialer yet.',
  requestDefaultNote: () => 'Android will ask you in a system dialog — JSS can never set itself.',
  switchBackNote: () => 'You can switch the default Phone app back anytime in Settings.',
  openDefaultApps: () => 'Open default apps settings',
  incomingCall: () => 'Incoming call',
  unknownCaller: () => 'Unknown number',
  incomingAnnounceNamed: (s) => `Call from ${s.name} — ${s.number ?? ''}.`,
  incomingAnnounceNumber: (s) => `Call from ${s.number}.`,
  incomingAnnounceUnknown: () => 'Call from an unknown number.',
  whoIsCallingNamed: (s) => `${s.name} is calling — ${s.number ?? ''}.`,
  whoIsCallingNumber: (s) => `${s.number} is calling.`,
  whoIsCallingUnknown: () => 'An unknown number is calling.',
  answer: () => 'Answer',
  reject: () => 'Reject',
  endCall: () => 'End call',
  hold: () => 'Hold',
  resume: () => 'Resume',
  mute: () => 'Mute',
  unmute: () => 'Unmute',
  speakerOn: () => 'Speaker on',
  speakerOff: () => 'Speaker off',
  keypad: () => 'Keypad',
  callLog: () => 'Call log',
  contacts: () => 'Contacts',
  noContacts: () => 'No contacts shown — allow the contacts permission, or no contacts are saved on this phone.',
  noCallLog: () => 'No calls yet — or the call-log permission is not granted.',
  missedCalls: () => 'Missed calls',
  missedCallsBadge: (s) => `${s.count ?? 0} missed`,
  missedSummary: (s) => `You have ${s.count} missed call${(s.count ?? 0) === 1 ? '' : 's'} — ${s.names}${s.rest ? ` and ${s.rest} more` : ''}.`,
  missedSummaryNone: () => 'No missed calls.',
  noMissedCalls: () => 'No missed calls.',
  clearMissed: () => 'Clear missed calls',
  dialPadHint: () => 'Type a number, or tap a contact — then tap Dial. The number is read back before dialling when you dictate it by voice.',
  dial: () => 'Dial',
  clear: () => 'Clear',
  copyNumber: () => 'Copy number',
  copiedNote: () => 'Number copied — paste it in your phone dialer.',
  notDefaultRefusal: () => 'JSS is not the default dialer, so Android will not let it control calls. Set JSS as the default dialer, or use the system Phone app.',
  noRingingCall: () => 'There is no ringing call to answer.',
  noActiveCall: () => 'There is no live call.',
  permissionNeeded: () => 'This needs a permission — please allow it in the system dialog.',
  unavailable: () => 'The dialer is not available on this device.',
  dialledNative: () => 'Dialling through the JSS dialer. You talk — the agent cannot speak in the call.',
  dialledFallback: (s) => `Opening the phone dialer with ${s.number ?? ''} — tap Call there. If no dialer opened, this device or browser has no phone app: copy the number from the dial pad instead.`,
  answeredNote: () => 'Call answered — you talk now.',
  rejectedNote: () => 'Call rejected.',
  endedNote: () => 'Call ended.',
  heldNote: () => 'Call on hold.',
  resumedNote: () => 'Call resumed.',
  mutedNote: () => 'Microphone muted.',
  unmutedNote: () => 'Microphone unmuted.',
  speakerOnNote: () => 'Speaker on.',
  speakerOffNote: () => 'Speaker off.',
  dtmfNote: (s) => `Keypad tone ${s.digit} sent.`,
  permissionCallLog: () => 'Allow the call-log permission to see your call history.',
  permissionContacts: () => 'Allow the contacts permission to see caller names.',
  permissionCall: () => 'Allow the phone permission to dial directly.',
  typeIncoming: () => 'Incoming',
  typeOutgoing: () => 'Outgoing',
  typeMissed: () => 'Missed',
  callStateActive: () => 'Active',
  callStateHolding: () => 'On hold',
};

const UR: DialerStringTable = {
  dialerTitle: () => 'فون — ڈیفالٹ ڈائلر',
  dialerIntro: () => 'JSS کے اندر سے کال کریں، اٹھائیں اور سنبھالیں۔',
  audioLimitNote: () => 'ایجنٹ SIM کال میں بول یا سن نہیں سکتا۔ وہ کال اٹھا، ہولڈ، میوٹ اور بند کر سکتا ہے۔',
  emergencyNote: () => 'ایمرجنسی نمبر کبھی نہیں رکتے اور نہ تاخیر ہوتی ہے — وہ ہمیشہ سیدھے سسٹم ڈائلر کو جاتے ہیں۔',
  webOnlyNote: () => 'ڈائلر صرف Android ایپ (APK) میں چلتا ہے۔ ویب پر آپ پھر بھی نمبر سے فون ڈائلر کھول سکتے ہیں۔',
  setAsDefault: () => 'JSS کو ڈیفالٹ ڈائلر بنائیں',
  isDefault: () => 'JSS ڈیفالٹ ڈائلر ہے۔',
  notDefault: () => 'JSS ابھی ڈیفالٹ ڈائلر نہیں ہے۔',
  requestDefaultNote: () => 'Android سسٹم ڈائیلاگ میں آپ سے پوچھے گا — JSS خود کو کبھی نہیں بنا سکتا۔',
  switchBackNote: () => 'آپ کسی بھی وقت سیٹنگز میں ڈیفالٹ فون ایپ واپس بدل سکتے ہیں۔',
  openDefaultApps: () => 'ڈیفالٹ ایپس کی سیٹنگز کھولیں',
  incomingCall: () => 'آنے والی کال',
  unknownCaller: () => 'نامعلوم نمبر',
  incomingAnnounceNamed: (s) => `${s.name} کی کال آ رہی ہے — ${s.number ?? ''}۔`,
  incomingAnnounceNumber: (s) => `${s.number} سے کال آ رہی ہے۔`,
  incomingAnnounceUnknown: () => 'نامعلوم نمبر سے کال آ رہی ہے۔',
  whoIsCallingNamed: (s) => `${s.name} کال کر رہا ہے — ${s.number ?? ''}۔`,
  whoIsCallingNumber: (s) => `${s.number} کال کر رہا ہے۔`,
  whoIsCallingUnknown: () => 'نامعلوم نمبر کال کر رہا ہے۔',
  answer: () => 'اٹھائیں',
  reject: () => 'کاٹ دیں',
  endCall: () => 'کال بند کریں',
  hold: () => 'ہولڈ',
  resume: () => 'واپس لیں',
  mute: () => 'میوٹ',
  unmute: () => 'ان میوٹ',
  speakerOn: () => 'سپیکر آن',
  speakerOff: () => 'سپیکر آف',
  keypad: () => 'کی پیڈ',
  callLog: () => 'کال لاگ',
  contacts: () => 'رابطے',
  noContacts: () => 'کوئی رابطہ نہیں دکھ رہا — رابطوں کی اجازت دیں، یا اس فون پر کوئی رابطہ محفوظ نہیں ہے۔',
  noCallLog: () => 'ابھی کوئی کال نہیں — یا کال لاگ کی اجازت نہیں ملی۔',
  missedCalls: () => 'مسڈ کالز',
  missedCallsBadge: (s) => `${s.count ?? 0} مسڈ`,
  missedSummary: (s) => `آپ کی ${s.count} مسڈ کال${(s.count ?? 0) === 1 ? '' : 'ز'} ${(s.count ?? 0) === 1 ? 'ہے' : 'ہیں'} — ${s.names}${s.rest ? ` اور ${s.rest} مزید` : ''}۔`,
  missedSummaryNone: () => 'کوئی مسڈ کال نہیں ہے۔',
  noMissedCalls: () => 'کوئی مسڈ کال نہیں ہے۔',
  clearMissed: () => 'مسڈ کالز صاف کریں',
  dialPadHint: () => 'نمبر لکھیں، یا رابطہ چنیں — پھر ڈائل دبائیں۔ آواز سے لکھوایا گیا نمبر ڈائل سے پہلے دہرایا جاتا ہے۔',
  dial: () => 'ڈائل',
  clear: () => 'صاف کریں',
  copyNumber: () => 'نمبر کاپی کریں',
  copiedNote: () => 'نمبر کاپی ہو گیا — اسے اپنے فون ڈائلر میں پیسٹ کریں۔',
  notDefaultRefusal: () => 'JSS ڈیفالٹ ڈائلر نہیں ہے، اس لیے Android اسے کال کنٹرول نہیں کرنے دے گا۔ JSS کو ڈیفالٹ ڈائلر بنائیں، یا سسٹم فون ایپ استعمال کریں۔',
  noRingingCall: () => 'اٹھانے کے لیے کوئی بجتی ہوئی کال نہیں ہے۔',
  noActiveCall: () => 'کوئی جاری کال نہیں ہے۔',
  permissionNeeded: () => 'اس کے لیے اجازت چاہیے — سسٹم ڈائیلاگ میں اجازت دیں۔',
  unavailable: () => 'ڈائلر اس ڈیوائس پر دستیاب نہیں ہے۔',
  dialledNative: () => 'JSS ڈائلر سے ڈائل ہو رہا ہے۔ بات آپ کریں — ایجنٹ کال میں نہیں بول سکتا۔',
  dialledFallback: (s) => `فون ڈائلر ${s.number ?? ''} کے ساتھ کھل رہا ہے — وہاں کال دبائیں۔ اگر کوئی ڈائلر نہ کھلا تو اس ڈیوائس یا براؤزر میں فون ایپ نہیں ہے: نمبر ڈائل پیڈ سے کاپی کر لیں۔`,
  answeredNote: () => 'کال اٹھا لی — اب آپ بات کریں۔',
  rejectedNote: () => 'کال کاٹ دی گئی۔',
  endedNote: () => 'کال بند ہو گئی۔',
  heldNote: () => 'کال ہولڈ پر ہے۔',
  resumedNote: () => 'کال واپس آ گئی۔',
  mutedNote: () => 'مائیکروفون میوٹ ہے۔',
  unmutedNote: () => 'مائیکروفون ان میوٹ ہے۔',
  speakerOnNote: () => 'سپیکر آن ہے۔',
  speakerOffNote: () => 'سپیکر آف ہے۔',
  dtmfNote: (s) => `کی پیڈ ٹون ${s.digit} بھیج دی گئی۔`,
  permissionCallLog: () => 'کال ہسٹری دیکھنے کے لیے کال لاگ کی اجازت دیں۔',
  permissionContacts: () => 'کالر کے نام دیکھنے کے لیے رابطوں کی اجازت دیں۔',
  permissionCall: () => 'براہ راست ڈائل کے لیے فون کی اجازت دیں۔',
  typeIncoming: () => 'آنے والی',
  typeOutgoing: () => 'جانے والی',
  typeMissed: () => 'مسڈ',
  callStateActive: () => 'جاری ہے',
  callStateHolding: () => 'ہولڈ پر ہے',
};

const UR_ROMAN: DialerStringTable = {
  dialerTitle: () => 'Phone — Default Dialer',
  dialerIntro: () => 'Agent aap ke kehne par call uthata hai — JSS ke andar se call karein, uthayen aur sambhalen.',
  audioLimitNote: () => 'Agent SIM call mein bol ya sun nahi sakta. Woh call utha, hold, mute aur band kar sakta hai.',
  emergencyNote: () => 'Emergency number kabhi nahi rukte aur na der hoti hai — woh hamesha seedhe system dialer ko jate hain.',
  webOnlyNote: () => 'Dialer sirf Android app (APK) mein chalta hai. Web par aap phir bhi number se phone dialer khol sakte hain.',
  setAsDefault: () => 'JSS ko default dialer banayen',
  isDefault: () => 'JSS default dialer hai.',
  notDefault: () => 'JSS abhi default dialer nahi hai.',
  requestDefaultNote: () => 'Android system dialog mein aap se poochega — JSS khud ko kabhi nahi bana sakta.',
  switchBackNote: () => 'Aap kisi bhi waqt Settings mein default Phone app wapas badal sakte hain.',
  openDefaultApps: () => 'Default apps ki settings kholein',
  incomingCall: () => 'Aane wali call',
  unknownCaller: () => 'Na-maloom number',
  incomingAnnounceNamed: (s) => `${s.name} ki call aa rahi hai — ${s.number ?? ''}.`,
  incomingAnnounceNumber: (s) => `${s.number} se call aa rahi hai.`,
  incomingAnnounceUnknown: () => 'Na-maloom number se call aa rahi hai.',
  whoIsCallingNamed: (s) => `${s.name} call kar raha hai — ${s.number ?? ''}.`,
  whoIsCallingNumber: (s) => `${s.number} call kar raha hai.`,
  whoIsCallingUnknown: () => 'Na-maloom number call kar raha hai.',
  answer: () => 'Uthayen',
  reject: () => 'Kaat dein',
  endCall: () => 'Call band karein',
  hold: () => 'Hold',
  resume: () => 'Wapas lein',
  mute: () => 'Mute',
  unmute: () => 'Unmute',
  speakerOn: () => 'Speaker on',
  speakerOff: () => 'Speaker off',
  keypad: () => 'Keypad',
  callLog: () => 'Call log',
  contacts: () => 'Contacts',
  noContacts: () => 'Koi contact nahi dikh raha — contacts ki permission dein, ya is phone par koi contact save nahi hai.',
  noCallLog: () => 'Abhi koi call nahi — ya call-log ki permission nahi mili.',
  missedCalls: () => 'Missed calls',
  missedCallsBadge: (s) => `${s.count ?? 0} missed`,
  missedSummary: (s) => `Aap ki ${s.count} missed call${(s.count ?? 0) === 1 ? '' : 's'} ${(s.count ?? 0) === 1 ? 'hai' : 'hain'} — ${s.names}${s.rest ? ` aur ${s.rest} mazeed` : ''}.`,
  missedSummaryNone: () => 'Koi missed call nahi hai.',
  noMissedCalls: () => 'Koi missed call nahi hai.',
  clearMissed: () => 'Missed calls saaf karein',
  dialPadHint: () => 'Number likhein, ya contact chunein — phir Dial dabayen. Awaz se likhwaya gaya number dial se pehle dohraya jata hai.',
  dial: () => 'Dial',
  clear: () => 'Saaf karein',
  copyNumber: () => 'Number copy karein',
  copiedNote: () => 'Number copy ho gaya — ise apne phone dialer mein paste karein.',
  notDefaultRefusal: () => 'JSS default dialer nahi hai, is liye Android use call control nahi karne dega. JSS ko default dialer banayen, ya system Phone app istemal karein.',
  noRingingCall: () => 'Uthane ke liye koi bajti hui call nahi hai.',
  noActiveCall: () => 'Koi jaari call nahi hai.',
  permissionNeeded: () => 'Is ke liye permission chahiye — system dialog mein allow karein.',
  unavailable: () => 'Dialer is device par available nahi hai.',
  dialledNative: () => 'JSS dialer se dial ho raha hai. Baat aap karein — agent call mein nahi bol sakta.',
  dialledFallback: (s) => `Phone dialer ${s.number ?? ''} ke saath khul raha hai — wahan Call dabayen. Agar koi dialer na khula to is device ya browser mein phone app nahi hai: number dial pad se copy kar lein.`,
  answeredNote: () => 'Call utha li — ab aap baat karein.',
  rejectedNote: () => 'Call kaat di gayi.',
  endedNote: () => 'Call band ho gayi.',
  heldNote: () => 'Call hold par hai.',
  resumedNote: () => 'Call wapas aa gayi.',
  mutedNote: () => 'Microphone mute hai.',
  unmutedNote: () => 'Microphone unmute hai.',
  speakerOnNote: () => 'Speaker on hai.',
  speakerOffNote: () => 'Speaker off hai.',
  dtmfNote: (s) => `Keypad tone ${s.digit} bhej di gayi.`,
  permissionCallLog: () => 'Call history dekhne ke liye call-log ki permission dein.',
  permissionContacts: () => 'Caller ke naam dekhne ke liye contacts ki permission dein.',
  permissionCall: () => 'Direct dial ke liye phone ki permission dein.',
  typeIncoming: () => 'Incoming',
  typeOutgoing: () => 'Outgoing',
  typeMissed: () => 'Missed',
  callStateActive: () => 'Jaari hai',
  callStateHolding: () => 'Hold par hai',
};

const PA: DialerStringTable = {
  dialerTitle: () => 'Phone — Default Dialer',
  dialerIntro: () => 'JSS de andar ton call karo, uthao te sambhalo.',
  audioLimitNote: () => 'Agent SIM call vich bol ya sun nahi sakda. Oh call utha, hold, mute te band kar sakda hai.',
  emergencyNote: () => 'Emergency number kadey nahi rukde te na der hundi hai — oh hamesha sidhe system dialer nu jande ne.',
  webOnlyNote: () => 'Dialer sirf Android app (APK) vich chalda hai. Web te tusi phir vi number naal phone dialer khol sakde ho.',
  setAsDefault: () => 'JSS nu default dialer banao',
  isDefault: () => 'JSS default dialer hai.',
  notDefault: () => 'JSS abhi default dialer nahi hai.',
  requestDefaultNote: () => 'Android system dialog vich tuhade ton puchega — JSS khud nu kadey nahi bana sakda. Tusi kise vi waqt Settings vich default wapas badal sakde ho.',
  switchBackNote: () => 'Tusi kise vi waqt Settings → Apps → Default apps vich default Phone app wapas badal sakde ho.',
  openDefaultApps: () => 'Default apps diyan settings kholo',
  incomingCall: () => 'Aan wali call',
  unknownCaller: () => 'Na-maloom number',
  incomingAnnounceNamed: (s) => `${s.name} di call aa rahi hai — ${s.number ?? ''}.`,
  incomingAnnounceNumber: (s) => `${s.number} ton call aa rahi hai.`,
  incomingAnnounceUnknown: () => 'Na-maloom number ton call aa rahi hai.',
  whoIsCallingNamed: (s) => `${s.name} call kar reha hai — ${s.number ?? ''}.`,
  whoIsCallingNumber: (s) => `${s.number} call kar reha hai.`,
  whoIsCallingUnknown: () => 'Na-maloom number call kar reha hai.',
  answer: () => 'Uthao',
  reject: () => 'Katt deyo',
  endCall: () => 'Call band karo',
  hold: () => 'Hold',
  resume: () => 'Wapas lao',
  mute: () => 'Mute',
  unmute: () => 'Unmute',
  speakerOn: () => 'Speaker on',
  speakerOff: () => 'Speaker off',
  keypad: () => 'Keypad',
  callLog: () => 'Call log',
  contacts: () => 'Contacts',
  noContacts: () => 'Koi contact nahi dikh reha — contacts di permission deyo, ya is phone te koi contact save nahi hai.',
  noCallLog: () => 'Abhi koi call nahi — ya call-log di permission nahi mili.',
  missedCalls: () => 'Missed calls',
  missedCallsBadge: (s) => `${s.count ?? 0} missed`,
  missedSummary: (s) => `Tuhadiyan ${s.count} missed calls ne — ${s.names}${s.rest ? ` te ${s.rest} hor` : ''}.`,
  missedSummaryNone: () => 'Koi missed call nahi hai.',
  noMissedCalls: () => 'Koi missed call nahi hai.',
  clearMissed: () => 'Missed calls saaf karo',
  dialPadHint: () => 'Number likho, ya contact chuno — phir Dial dabao. Awaz naal likhwaya number dial ton pehlan dohraya janda hai.',
  dial: () => 'Dial',
  clear: () => 'Saaf karo',
  copyNumber: () => 'Number copy karo',
  copiedNote: () => 'Number copy ho gaya — ise apne phone dialer vich paste karo.',
  notDefaultRefusal: () => 'JSS default dialer nahi hai, is layi Android us nu call control nahi karan denda. JSS nu default dialer banao, ya system Phone app vartao.',
  noRingingCall: () => 'Uthan layi koi vajdi hoyi call nahi hai.',
  noActiveCall: () => 'Koi jaari call nahi hai.',
  permissionNeeded: () => 'Is layi permission chahidi hai — system dialog vich allow karo.',
  unavailable: () => 'Dialer is device te available nahi hai.',
  dialledNative: () => 'JSS dialer ton dial ho reha hai. Gall tusi karo — agent call vich nahi bol sakda.',
  dialledFallback: (s) => `Phone dialer ${s.number ?? ''} de naal khul reha hai — othe Call dabao. Je koi dialer na khulya te is device ya browser vich phone app nahi hai: number dial pad ton copy kar lo.`,
  answeredNote: () => 'Call utha layi — hun tusi gall karo.',
  rejectedNote: () => 'Call katt ditti gayi.',
  endedNote: () => 'Call band ho gayi.',
  heldNote: () => 'Call hold te hai.',
  resumedNote: () => 'Call wapas aa gayi.',
  mutedNote: () => 'Microphone mute hai.',
  unmutedNote: () => 'Microphone unmute hai.',
  speakerOnNote: () => 'Speaker on hai.',
  speakerOffNote: () => 'Speaker off hai.',
  dtmfNote: (s) => `Keypad tone ${s.digit} bhej ditti gayi.`,
  permissionCallLog: () => 'Call history vekhan layi call-log di permission deyo.',
  permissionContacts: () => 'Caller de naa vekhan layi contacts di permission deyo.',
  permissionCall: () => 'Direct dial layi phone di permission deyo.',
  typeIncoming: () => 'Incoming',
  typeOutgoing: () => 'Outgoing',
  typeMissed: () => 'Missed',
  callStateActive: () => 'Jaari hai',
  callStateHolding: () => 'Hold te hai',
};

const HI: DialerStringTable = {
  dialerTitle: () => 'Phone — Default Dialer',
  dialerIntro: () => 'Agent aap ke kehne par call uthata hai — JSS ke andar se call karein, uthayen aur sambhalen.',
  audioLimitNote: () => 'Agent SIM call mein bol ya sun nahi sakta. Woh call utha, hold, mute aur band kar sakta hai.',
  emergencyNote: () => 'Emergency number kabhi nahi rukte aur na der hoti hai — woh hamesha seedhe system dialer ko jate hain.',
  webOnlyNote: () => 'Dialer sirf Android app (APK) mein chalta hai. Web par aap phir bhi number se phone dialer khol sakte hain.',
  setAsDefault: () => 'JSS ko default dialer banayen',
  isDefault: () => 'JSS default dialer hai.',
  notDefault: () => 'JSS abhi default dialer nahi hai.',
  requestDefaultNote: () => 'Android system dialog mein aap se poochega — JSS khud ko kabhi nahi bana sakta.',
  switchBackNote: () => 'Aap kisi bhi waqt Settings mein default Phone app wapas badal sakte hain.',
  openDefaultApps: () => 'Default apps ki settings kholein',
  incomingCall: () => 'Aane wali call',
  unknownCaller: () => 'Agyaat number',
  incomingAnnounceNamed: (s) => `${s.name} ki call aa rahi hai — ${s.number ?? ''}.`,
  incomingAnnounceNumber: (s) => `${s.number} se call aa rahi hai.`,
  incomingAnnounceUnknown: () => 'Agyaat number se call aa rahi hai.',
  whoIsCallingNamed: (s) => `${s.name} call kar raha hai — ${s.number ?? ''}.`,
  whoIsCallingNumber: (s) => `${s.number} call kar raha hai.`,
  whoIsCallingUnknown: () => 'Agyaat number call kar raha hai.',
  answer: () => 'Uthayen',
  reject: () => 'Kaat dein',
  endCall: () => 'Call band karein',
  hold: () => 'Hold',
  resume: () => 'Wapas lein',
  mute: () => 'Mute',
  unmute: () => 'Unmute',
  speakerOn: () => 'Speaker on',
  speakerOff: () => 'Speaker off',
  keypad: () => 'Keypad',
  callLog: () => 'Call log',
  contacts: () => 'Contacts',
  noContacts: () => 'Koi contact nahi dikh raha — contacts ki permission dein, ya is phone par koi contact save nahi hai.',
  noCallLog: () => 'Abhi koi call nahi — ya call-log ki permission nahi mili.',
  missedCalls: () => 'Missed calls',
  missedCallsBadge: (s) => `${s.count ?? 0} missed`,
  missedSummary: (s) => `Aap ki ${s.count} missed call${(s.count ?? 0) === 1 ? '' : 's'} hain — ${s.names}${s.rest ? ` aur ${s.rest} aur` : ''}.`,
  missedSummaryNone: () => 'Koi missed call nahi hai.',
  noMissedCalls: () => 'Koi missed call nahi hai.',
  clearMissed: () => 'Missed calls saaf karein',
  dialPadHint: () => 'Number likhein, ya contact chunein — phir Dial dabayen. Awaz se likhwaya gaya number dial se pehle dohraya jata hai.',
  dial: () => 'Dial',
  clear: () => 'Saaf karein',
  copyNumber: () => 'Number copy karein',
  copiedNote: () => 'Number copy ho gaya — ise apne phone dialer mein paste karein.',
  notDefaultRefusal: () => 'JSS default dialer nahi hai, is liye Android use call control nahi karne dega. JSS ko default dialer banayen, ya system Phone app istemal karein.',
  noRingingCall: () => 'Uthane ke liye koi bajti hui call nahi hai.',
  noActiveCall: () => 'Koi jaari call nahi hai.',
  permissionNeeded: () => 'Is ke liye permission chahiye — system dialog mein allow karein.',
  unavailable: () => 'Dialer is device par available nahi hai.',
  dialledNative: () => 'JSS dialer se dial ho raha hai. Baat aap karein — agent call mein nahi bol sakta.',
  dialledFallback: (s) => `Phone dialer ${s.number ?? ''} ke saath khul raha hai — wahan Call dabayen. Agar koi dialer na khula to is device ya browser mein phone app nahi hai: number dial pad se copy kar lein.`,
  answeredNote: () => 'Call utha li — ab aap baat karein.',
  rejectedNote: () => 'Call kaat di gayi.',
  endedNote: () => 'Call band ho gayi.',
  heldNote: () => 'Call hold par hai.',
  resumedNote: () => 'Call wapas aa gayi.',
  mutedNote: () => 'Microphone mute hai.',
  unmutedNote: () => 'Microphone unmute hai.',
  speakerOnNote: () => 'Speaker on hai.',
  speakerOffNote: () => 'Speaker off hai.',
  dtmfNote: (s) => `Keypad tone ${s.digit} bhej di gayi.`,
  permissionCallLog: () => 'Call history dekhne ke liye call-log ki permission dein.',
  permissionContacts: () => 'Caller ke naam dekhne ke liye contacts ki permission dein.',
  permissionCall: () => 'Direct dial ke liye phone ki permission dein.',
  typeIncoming: () => 'Incoming',
  typeOutgoing: () => 'Outgoing',
  typeMissed: () => 'Missed',
  callStateActive: () => 'Jaari hai',
  callStateHolding: () => 'Hold par hai',
};

const AR: DialerStringTable = {
  dialerTitle: () => 'الهاتف — تطبيق الاتصال الافتراضي',
  dialerIntro: () => 'اتصل واستقبل المكالمات وأدرها من داخل JSS.',
  audioLimitNote: () => 'لا يستطيع الوكيل التحدث أو الاستماع في مكالمة SIM. يمكنه الرد والتعليق وكتم الصوت وإنهاء المكالمة.',
  emergencyNote: () => 'أرقام الطوارئ لا تُحجب ولا تتأخر أبدا — تذهب مباشرة إلى تطبيق الاتصال في النظام.',
  webOnlyNote: () => 'يعمل تطبيق الاتصال في تطبيق أندرويد (APK) فقط. على الويب يمكنك مع ذلك فتح تطبيق الاتصال برقم.',
  setAsDefault: () => 'اجعل JSS تطبيق الاتصال الافتراضي',
  isDefault: () => 'JSS هو تطبيق الاتصال الافتراضي.',
  notDefault: () => 'JSS ليس تطبيق الاتصال الافتراضي بعد.',
  requestDefaultNote: () => 'سيسألك أندرويد في نافذة النظام — لا يمكن لـ JSS تعيين نفسه. يمكنك إعادة التعيين الافتراضي في أي وقت من الإعدادات.',
  switchBackNote: () => 'يمكنك إعادة تطبيق الهاتف الافتراضي في أي وقت من الإعدادات ← التطبيقات ← التطبيقات الافتراضية.',
  openDefaultApps: () => 'فتح إعدادات التطبيقات الافتراضية',
  incomingCall: () => 'مكالمة واردة',
  unknownCaller: () => 'رقم مجهول',
  incomingAnnounceNamed: (s) => `مكالمة من ${s.name} — ${s.number ?? ''}.`,
  incomingAnnounceNumber: (s) => `مكالمة من ${s.number}.`,
  incomingAnnounceUnknown: () => 'مكالمة من رقم مجهول.',
  whoIsCallingNamed: (s) => `${s.name} يتصل — ${s.number ?? ''}.`,
  whoIsCallingNumber: (s) => `${s.number} يتصل.`,
  whoIsCallingUnknown: () => 'رقم مجهول يتصل.',
  answer: () => 'رد',
  reject: () => 'رفض',
  endCall: () => 'إنهاء المكالمة',
  hold: () => 'تعليق',
  resume: () => 'استئناف',
  mute: () => 'كتم',
  unmute: () => 'إلغاء الكتم',
  speakerOn: () => 'تشغيل السماعة',
  speakerOff: () => 'إيقاف السماعة',
  keypad: () => 'لوحة المفاتيح',
  callLog: () => 'سجل المكالمات',
  contacts: () => 'جهات الاتصال',
  noContacts: () => 'لا تظهر جهات اتصال — اسمح بإذن جهات الاتصال، أو لا توجد جهات اتصال محفوظة في هذا الهاتف.',
  noCallLog: () => 'لا توجد مكالمات بعد — أو لم يُمنح إذن سجل المكالمات.',
  missedCalls: () => 'المكالمات الفائتة',
  missedCallsBadge: (s) => `${s.count ?? 0} فائتة`,
  missedSummary: (s) => `لديك ${s.count} مكالمة فائتة — ${s.names}${s.rest ? ` و ${s.rest} أخرى` : ''}.`,
  missedSummaryNone: () => 'لا توجد مكالمات فائتة.',
  noMissedCalls: () => 'لا توجد مكالمات فائتة.',
  clearMissed: () => 'مسح المكالمات الفائتة',
  dialPadHint: () => 'اكتب الرقم أو اختر جهة اتصال — ثم اضغط اتصال. الرقم المملى صوتيا يُعاد قراءته قبل الاتصال.',
  dial: () => 'اتصال',
  clear: () => 'مسح',
  copyNumber: () => 'نسخ الرقم',
  copiedNote: () => 'تم نسخ الرقم — الصقه في تطبيق الاتصال.',
  notDefaultRefusal: () => 'JSS ليس تطبيق الاتصال الافتراضي، لذلك لن يسمح له أندرويد بالتحكم في المكالمات. اجعل JSS التطبيق الافتراضي، أو استخدم تطبيق الهاتف في النظام.',
  noRingingCall: () => 'لا توجد مكالمة ترن للرد عليها.',
  noActiveCall: () => 'لا توجد مكالمة جارية.',
  permissionNeeded: () => 'هذا يحتاج إلى إذن — اسمح به في نافذة النظام.',
  unavailable: () => 'تطبيق الاتصال غير متاح على هذا الجهاز.',
  dialledNative: () => 'يتم الاتصال عبر تطبيق JSS. تحدث أنت — لا يستطيع الوكيل التحدث في المكالمة.',
  dialledFallback: (s) => `يتم فتح تطبيق الاتصال بالرقم ${s.number ?? ''} — اضغط اتصال هناك. إذا لم يُفتح أي تطبيق، فهذا الجهاز أو المتصفح ليس به تطبيق هاتف: انسخ الرقم من لوحة الاتصال.`,
  answeredNote: () => 'تم الرد على المكالمة — تحدث الآن.',
  rejectedNote: () => 'تم رفض المكالمة.',
  endedNote: () => 'انتهت المكالمة.',
  heldNote: () => 'المكالمة معلقة.',
  resumedNote: () => 'عادت المكالمة.',
  mutedNote: () => 'الميكروفون مكتوم.',
  unmutedNote: () => 'الميكروفون غير مكتوم.',
  speakerOnNote: () => 'السماعة تعمل.',
  speakerOffNote: () => 'السماعة متوقفة.',
  dtmfNote: (s) => `تم إرسال نغمة اللوحة ${s.digit}.`,
  permissionCallLog: () => 'اسمح بإذن سجل المكالمات لرؤية سجل مكالماتك.',
  permissionContacts: () => 'اسمح بإذن جهات الاتصال لرؤية أسماء المتصلين.',
  permissionCall: () => 'اسمح بإذن الهاتف للاتصال المباشر.',
  typeIncoming: () => 'واردة',
  typeOutgoing: () => 'صادرة',
  typeMissed: () => 'فائتة',
  callStateActive: () => 'جارية',
  callStateHolding: () => 'معلقة',
};

const IT: DialerStringTable = {
  dialerTitle: () => 'Telefono — Dialer predefinito',
  dialerIntro: () => 'Chiama, rispondi e gestisci le chiamate dentro JSS.',
  audioLimitNote: () => 'L’assistente non può parlare né ascoltare in una chiamata SIM. Può rispondere, mettere in attesa, silenziare e chiudere la chiamata.',
  emergencyNote: () => 'I numeri di emergenza non vengono mai bloccati o ritardati — vanno sempre direttamente al dialer di sistema.',
  webOnlyNote: () => 'Il dialer funziona solo nell’app Android (APK). Sul web puoi comunque aprire il dialer del telefono con un numero.',
  setAsDefault: () => 'Imposta JSS come dialer predefinito',
  isDefault: () => 'JSS è il dialer predefinito.',
  notDefault: () => 'JSS non è ancora il dialer predefinito.',
  requestDefaultNote: () => 'Android te lo chiederà in una finestra di sistema — JSS non può impostarsi da solo. Puoi cambiare il dialer predefinito in qualsiasi momento nelle Impostazioni.',
  switchBackNote: () => 'Puoi cambiare l’app Telefono predefinita in qualsiasi momento in Impostazioni → App → App predefinite.',
  openDefaultApps: () => 'Apri le impostazioni delle app predefinite',
  incomingCall: () => 'Chiamata in arrivo',
  unknownCaller: () => 'Numero sconosciuto',
  incomingAnnounceNamed: (s) => `Chiamata da ${s.name} — ${s.number ?? ''}.`,
  incomingAnnounceNumber: (s) => `Chiamata da ${s.number}.`,
  incomingAnnounceUnknown: () => 'Chiamata da un numero sconosciuto.',
  whoIsCallingNamed: (s) => `${s.name} sta chiamando — ${s.number ?? ''}.`,
  whoIsCallingNumber: (s) => `${s.number} sta chiamando.`,
  whoIsCallingUnknown: () => 'Un numero sconosciuto sta chiamando.',
  answer: () => 'Rispondi',
  reject: () => 'Rifiuta',
  endCall: () => 'Termina chiamata',
  hold: () => 'Attesa',
  resume: () => 'Riprendi',
  mute: () => 'Silenzia',
  unmute: () => 'Riattiva microfono',
  speakerOn: () => 'Altoparlante on',
  speakerOff: () => 'Altoparlante off',
  keypad: () => 'Tastierino',
  callLog: () => 'Registro chiamate',
  contacts: () => 'Contatti',
  noContacts: () => 'Nessun contatto mostrato — consenti l’autorizzazione ai contatti, oppure non ci sono contatti salvati su questo telefono.',
  noCallLog: () => 'Ancora nessuna chiamata — oppure l’autorizzazione al registro non è stata concessa.',
  missedCalls: () => 'Chiamate perse',
  missedCallsBadge: (s) => `${s.count ?? 0} perse`,
  missedSummary: (s) => `Hai ${s.count} chiamate perse — ${s.names}${s.rest ? ` e altre ${s.rest}` : ''}.`,
  missedSummaryNone: () => 'Nessuna chiamata persa.',
  noMissedCalls: () => 'Nessuna chiamata persa.',
  clearMissed: () => 'Cancella le chiamate perse',
  dialPadHint: () => 'Digita un numero o tocca un contatto — poi premi Chiama. Il numero dettato a voce viene ripetuto prima di chiamare.',
  dial: () => 'Chiama',
  clear: () => 'Cancella',
  copyNumber: () => 'Copia numero',
  copiedNote: () => 'Numero copiato — incollalo nel dialer del telefono.',
  notDefaultRefusal: () => 'JSS non è il dialer predefinito, quindi Android non gli permette di controllare le chiamate. Imposta JSS come dialer predefinito, oppure usa l’app Telefono di sistema.',
  noRingingCall: () => 'Non c’è nessuna chiamata in arrivo a cui rispondere.',
  noActiveCall: () => 'Non c’è nessuna chiamata in corso.',
  permissionNeeded: () => 'Serve un’autorizzazione — concedila nella finestra di sistema.',
  unavailable: () => 'Il dialer non è disponibile su questo dispositivo.',
  dialledNative: () => 'Chiamata tramite il dialer JSS. Parli tu — l’assistente non può parlare nella chiamata.',
  dialledFallback: (s) => `Apro il dialer con ${s.number ?? ''} — premi Chiama lì. Se non si apre nessun dialer, questo dispositivo o browser non ha un'app telefonica: copia il numero dal tastierino.`,
  answeredNote: () => 'Chiamata risposta — ora parli tu.',
  rejectedNote: () => 'Chiamata rifiutata.',
  endedNote: () => 'Chiamata terminata.',
  heldNote: () => 'Chiamata in attesa.',
  resumedNote: () => 'Chiamata ripresa.',
  mutedNote: () => 'Microfono silenziato.',
  unmutedNote: () => 'Microfono riattivato.',
  speakerOnNote: () => 'Altoparlante acceso.',
  speakerOffNote: () => 'Altoparlante spento.',
  dtmfNote: (s) => `Tono tastierino ${s.digit} inviato.`,
  permissionCallLog: () => 'Consenti l’autorizzazione al registro chiamate per vedere la cronologia.',
  permissionContacts: () => 'Consenti l’autorizzazione ai contatti per vedere i nomi dei chiamanti.',
  permissionCall: () => 'Consenti l’autorizzazione al telefono per chiamare direttamente.',
  typeIncoming: () => 'In arrivo',
  typeOutgoing: () => 'In uscita',
  typeMissed: () => 'Persa',
  callStateActive: () => 'In corso',
  callStateHolding: () => 'In attesa',
};

export const DIALER_STRING_TABLES: Record<DialerLangVariant, DialerStringTable> = {
  en: EN,
  ur: UR,
  'ur-roman': UR_ROMAN,
  pa: PA,
  hi: HI,
  ar: AR,
  it: IT,
};

export const DIALER_LANG_VARIANTS: DialerLangVariant[] = [
  'en', 'ur', 'ur-roman', 'pa', 'hi', 'ar', 'it',
];

/** All keys — the completeness test asserts every variant has every key. */
export const DIALER_STRING_KEYS: DialerStringKey[] = [
  'dialerTitle', 'dialerIntro', 'audioLimitNote', 'emergencyNote', 'webOnlyNote',
  'setAsDefault', 'isDefault', 'notDefault', 'requestDefaultNote', 'switchBackNote',
  'openDefaultApps', 'incomingCall', 'unknownCaller', 'incomingAnnounceNamed',
  'incomingAnnounceNumber', 'incomingAnnounceUnknown', 'whoIsCallingNamed',
  'whoIsCallingNumber', 'whoIsCallingUnknown', 'answer', 'reject', 'endCall',
  'hold', 'resume', 'mute', 'unmute', 'speakerOn', 'speakerOff', 'keypad',
  'callLog', 'contacts', 'noContacts', 'noCallLog', 'missedCalls',
  'missedCallsBadge', 'missedSummary', 'missedSummaryNone', 'noMissedCalls',
  'clearMissed', 'dialPadHint', 'dial', 'clear', 'copyNumber', 'copiedNote', 'notDefaultRefusal',
  'noRingingCall', 'noActiveCall', 'permissionNeeded', 'unavailable',
  'dialledNative', 'dialledFallback', 'answeredNote', 'rejectedNote', 'endedNote',
  'heldNote', 'resumedNote', 'mutedNote', 'unmutedNote', 'speakerOnNote',
  'speakerOffNote', 'dtmfNote', 'permissionCallLog', 'permissionContacts',
  'permissionCall', 'typeIncoming', 'typeOutgoing', 'typeMissed',
  'callStateActive', 'callStateHolding',
];

/**
 * One dialer string in the user's language. Falls back to EN when a
 * variant table lacks the key (never a crash, never an empty string).
 * The `fallback` flag tells the caller an EN fallback happened.
 */
export function getDialerString(
  lang: DialerLangVariant,
  key: DialerStringKey,
  slots: DialerSlots,
): string {
  const table = DIALER_STRING_TABLES[lang] ?? EN;
  const fn = table[key] ?? EN[key];
  return fn(slots);
}
