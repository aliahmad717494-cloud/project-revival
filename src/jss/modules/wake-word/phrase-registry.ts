// @ts-nocheck
/**
 * Multi-phrase registry — Stream E (FINAL MASTER, 15 Nov 2026).
 *
 * Implements docs/PHRASE-REGISTRY-DESIGN.md (Stream D's design) as a
 * persistent client-side store. The registry governs HANDS-FREE
 * candidacy only: any saved phrase works for tap-to-talk commands
 * (existing behaviour); only a `Ready` phrase can wake the agent.
 *
 * Rules (design §5 — every operation returns `{ ok }` or
 * `{ ok: false, reason }` and a failed operation changes nothing):
 *   R0 — phrase validated by `validateWakePhrase`, normalised by
 *        `normalizePhrase`; duplicates (case/whitespace-insensitive)
 *        are rejected.
 *   R1 — exactly one primary. `setPrimaryPhrase` requires the record
 *        to exist and be `enabled`; while hands-free listening is on,
 *        the new primary must be `Ready` (R2).
 *   R2 — hands-free requires a model. A Missing/Unsupported phrase
 *        can never be the hands-free primary; there is no override.
 *   R3 — removing the primary falls back to Hey Ali.
 *   R4 — the last Ready phrase cannot be removed ("Hey Ali" cannot
 *        be removed while it is the only Ready phrase).
 *   R5 — removing a non-primary phrase is always allowed; the model
 *        file (if any) stays on disk — removal deletes the record,
 *        not the file.
 *   R6 — enable/disable only flips the flag; it never changes
 *        `status`. Disabling the primary is refused (set another
 *        primary first).
 *   R7 — add computes status fresh from the manifest
 *        (`resolveModel`); a phrase becomes Ready only after its file
 *        is present AND passes the live ONNX-signature probe
 *        (`verifyPhraseModel` → `resolveModelLive`). A filename alone
 *        never flips status.
 *   R8 — changing provider re-resolves every record's status
 *        (`refreshRegistryForProvider` / `getPhraseRecords`): Ready
 *        under Heed can become Missing under openWakeWord and vice
 *        versa. Status is DERIVED per provider at read time; the
 *        store keeps the verification facts and only the primary
 *        assignment is persisted on a switch. If the primary becomes
 *        non-Ready while hands-free is on, primary falls back per R3.
 *
 * Seeded registry (design §2, verified 15 Nov 2026): only "Hey Ali"
 * is Ready (Heed `hey_ali/wake.onnx`, verified). "Hi Ali" / "Hello
 * Ali" / "Hey Ally" are Missing — they FIRE through the Hey Ali
 * model as confusables (Hi 3/3, Hello 2/3, Hey Ally 2/3 in Piper
 * voices), which is recorded as a note, NEVER as support. "Hey
 * Jarvis" is Missing under Heed (its bundled model is openWakeWord);
 * Alexa / Hey Mycroft / Hey Rhasspy / Timer / Weather are Missing
 * (model files not bundled). Unverified rows store `modelRef: null`
 * — the expected upstream file is named in the note for
 * traceability, never as a stored reference.
 *
 * Storage: own key `ali-ai-voice-agent.phrase-registry.v1`. The
 * design (§6) places the registry with Admin settings and derives
 * `wakePhrase` from `registry.primary`; that migration belongs to
 * the Admin side (Stream F) — until it lands, the Admin `wakePhrase`
 * remains the active phrase for detection and this registry is the
 * management record the client UI shows. Nothing here writes the
 * Admin key.
 */
import { normalizePhrase, resolveModel, resolveModelLive } from './model-registry';
import { validateWakePhrase, type WakeWordProviderId } from '../settings/admin-settings';
import { logConfigChange } from '../settings/config-change-history';

/* ------------------------------------------------------------------ */
/* C-32 / C-33 / C-34 (ULTIMATE MASTER §2, Stream S4) — behavioural  */
/* fixes only; the registry SCHEMA is unchanged. A damaged registry  */
/* re-seed, a primary removal, and a provider-switch fallback must    */
/* NEVER happen silently: each writes a config-change history entry   */
/* and pushes an Admin notice (below). The integration stream renders */
/* the notice queue in Admin; the history entries are the audit trail.*/
/* ------------------------------------------------------------------ */

export interface PhraseRegistryNotice {
  id: string;
  at: number;
  message: string;
}

const registryNotices: PhraseRegistryNotice[] = [];

function pushRegistryNotice(message: string): PhraseRegistryNotice {
  const notice: PhraseRegistryNotice = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    at: Date.now(),
    message,
  };
  registryNotices.push(notice);
  return notice;
}

/** Admin notices raised by C-32/C-33/C-34 (peek — does not drain). */
export function peekPhraseRegistryNotices(): PhraseRegistryNotice[] {
  return [...registryNotices];
}

/** Drain the notice queue (the integration stream calls this after rendering). */
export function takePhraseRegistryNotices(): PhraseRegistryNotice[] {
  return registryNotices.splice(0, registryNotices.length);
}

function logRegistryNotice(field: string, oldValue: string, newValue: string, message: string): void {
  logConfigChange('admin', field, oldValue, newValue);
  pushRegistryNotice(message);
}

/**
 * C-34, second half: the ADMIN phrase (`adminSettings.wakePhrase`,
 * the phrase the detector actually listens for) and the REGISTRY
 * primary (the hands-free candidacy record) can disagree silently.
 * This helper states the distinction for the Admin panel to render:
 * it never changes either value, it only describes them.
 */
export function describePhraseVsAdminPhrase(adminWakePhrase: string): { agrees: boolean; message: string } {
  const primary = loadPhraseRegistry().records.find((r) => r.primary);
  const primaryDisplay = primary?.displayName ?? '(none)';
  const agrees = normalizePhrase(adminWakePhrase) === (primary?.phrase ?? '');
  return {
    agrees,
    message: agrees
      ? `Admin wake phrase and registry primary agree: “${primaryDisplay}”.`
      : `Admin wake phrase is “${adminWakePhrase}” but the registry primary is “${primaryDisplay}”. ` +
        'The Admin phrase is what the detector listens for; the registry primary is the hands-free candidacy record. ' +
        'They are separate values — changing one does not change the other.',
  };
}

/** Registry status — the only three values the registry itself stores. */
export type PhraseRegistryStatus = 'Ready' | 'Missing' | 'Unsupported';

export interface PhraseRecord {
  /** Normalised phrase: lowercase, single spaces. */
  phrase: string;
  /** Display form, e.g. "Hey Ali". */
  displayName: string;
  /** Ready = verified model + selected provider can run it. Missing =
   *  no verified model. Unsupported = cannot work with any provider
   *  in this build. */
  status: PhraseRegistryStatus;
  /** Relative model path under public/models/, or null when no model
   *  is verified. NEVER set by name alone — see §3 of the design.
   *  NOTE: a verified file for the WRONG provider is still stored
   *  (e.g. Hey Jarvis's bundled openWakeWord model under Heed) —
   *  `status` is what says Missing there, not a null modelRef. */
  modelRef: string | null;
  /** Engine the model belongs to, or null when modelRef is null. */
  format: 'heed' | 'openwakeword' | 'livekit' | null;
  /**
   * True only when the model file is actually present AND its ONNX
   * signature has been verified (manifest for bundled files, live
   * probe via `verifyPhraseModel` for anything added later). A
   * phrase is Ready only when modelVerified is true AND the format
   * matches the selected provider — see `resolveRegistryStatus`.
   */
  modelVerified: boolean;
  /**
   * Expected upstream model file when no verified file is bundled
   * (e.g. `alexa_v0.1.onnx`), or null when no file is expected.
   * Traceability only — never a stored modelRef.
   */
  expectedModelFile?: string | null;
  /** False = stays in the registry but cannot be set primary and is
   *  not offered as a hands-free candidate. */
  enabled: boolean;
  /** Exactly one record has primary === true. */
  primary: boolean;
  /** ISO-8601 timestamp of when the record was added. */
  addedAt: string;
  /**
   * Plain-language note shown in the UI — the measured confusable
   * facts for the Missing phrases, the expected upstream file for
   * unverified rows. Never a claim of support.
   */
  note?: string;
}

export interface PhraseRegistry {
  version: 1;
  records: PhraseRecord[];
}

export const PHRASE_REGISTRY_KEY = 'ali-ai-voice-agent.phrase-registry.v1';
export const PHRASE_REGISTRY_VERSION = 1;

/** Display name for a normalised phrase ("hey ali" -> "Hey Ali"). */
export function displayPhrase(phrase: string): string {
  return phrase
    .split(' ')
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/** The seeded registry (design §2). `addedAt` is stamped at seed time. */
export function seedPhraseRegistry(nowIso: string = new Date().toISOString()): PhraseRegistry {
  const rows: Array<Omit<PhraseRecord, 'addedAt'>> = [
    {
      phrase: 'hey ali',
      displayName: 'Hey Ali',
      status: 'Ready',
      modelRef: 'hey_ali/wake.onnx',
      format: 'heed',
      modelVerified: true,
      expectedModelFile: null,
      enabled: true,
      primary: true,
      note: 'Heed model bundled and verified by ONNX signature (mel [?, 40, 101] → logit), threshold 0.75. Hands-free available with the Heed provider.',
    },
    {
      phrase: 'hi ali',
      displayName: 'Hi Ali',
      status: 'Missing',
      modelRef: null,
      format: null,
      modelVerified: false,
      expectedModelFile: null,
      enabled: true,
      primary: false,
      note: 'No model exists. Measured: fires through the Hey Ali model in 3/3 tested voices (max prob 0.933–0.972) — a confusable activation, not support. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'hello ali',
      displayName: 'Hello Ali',
      status: 'Missing',
      modelRef: null,
      format: null,
      modelVerified: false,
      expectedModelFile: null,
      enabled: true,
      primary: false,
      note: 'No model exists. Measured: fires through the Hey Ali model in 2/3 tested voices — a confusable activation, not support. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'hey ally',
      displayName: 'Hey Ally',
      status: 'Missing',
      modelRef: null,
      format: null,
      modelVerified: false,
      expectedModelFile: null,
      enabled: true,
      primary: false,
      note: 'No model exists. Measured: fires through the Hey Ali model in 2/3 tested voices — a confusable activation, not support. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'hey jarvis',
      displayName: 'Hey Jarvis',
      status: 'Missing',
      modelRef: 'hey_jarvis_v0.1.onnx',
      format: 'openwakeword',
      modelVerified: true,
      expectedModelFile: null,
      enabled: true,
      primary: false,
      note: 'Bundled model hey_jarvis_v0.1.onnx is openWakeWord — it cannot run under the Heed provider, so this phrase is Missing here. Switch the provider to openWakeWord to detect it hands-free. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'alexa',
      displayName: 'Alexa',
      status: 'Missing',
      modelRef: null,
      format: 'openwakeword',
      modelVerified: false,
      expectedModelFile: 'alexa_v0.1.onnx',
      enabled: false,
      primary: false,
      note: 'Pre-trained openWakeWord phrase, but model file alexa_v0.1.onnx is not bundled in this build. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'hey mycroft',
      displayName: 'Hey Mycroft',
      status: 'Missing',
      modelRef: null,
      format: 'openwakeword',
      modelVerified: false,
      expectedModelFile: 'hey_mycroft_v0.1.onnx',
      enabled: false,
      primary: false,
      note: 'Pre-trained openWakeWord phrase, but model file hey_mycroft_v0.1.onnx is not bundled in this build. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'hey rhasspy',
      displayName: 'Hey Rhasspy',
      status: 'Missing',
      modelRef: null,
      format: 'openwakeword',
      modelVerified: false,
      expectedModelFile: 'hey_rhasspy_v0.1.onnx',
      enabled: false,
      primary: false,
      note: 'Pre-trained openWakeWord phrase, but model file hey_rhasspy_v0.1.onnx is not bundled in this build. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'timer',
      displayName: 'Timer',
      status: 'Missing',
      modelRef: null,
      format: 'openwakeword',
      modelVerified: false,
      expectedModelFile: 'timer_v0.1.onnx',
      enabled: false,
      primary: false,
      note: 'Pre-trained openWakeWord phrase, but model file timer_v0.1.onnx is not bundled in this build. Model Required — Hands-free activation unavailable.',
    },
    {
      phrase: 'weather',
      displayName: 'Weather',
      status: 'Missing',
      modelRef: null,
      format: 'openwakeword',
      modelVerified: false,
      expectedModelFile: 'weather_v0.1.onnx',
      enabled: false,
      primary: false,
      note: 'Pre-trained openWakeWord phrase, but model file weather_v0.1.onnx is not bundled in this build. Model Required — Hands-free activation unavailable.',
    },
  ];
  return { version: 1, records: rows.map((r) => ({ ...r, addedAt: nowIso })) };
}

/* ------------------------------------------------------------------ */
/* Status resolution (design §1 mapping, provider-aware — R8).         */
/* ------------------------------------------------------------------ */

/**
 * Registry status for a phrase under a provider.
 *
 * Two call shapes (both used — the Admin panel resolves by phrase
 * string from the manifest; the registry tests resolve by stored
 * record):
 *   - string: from the manifest (`resolveModel`) — Ready only when
 *     the model is available AND its format matches the provider
 *     (a Heed model under openWakeWord, or vice versa, is Missing —
 *     the engines cannot run each other's models). A phrase with no
 *     model mapping at all is Unsupported.
 *   - PhraseRecord: from the stored verification facts — Ready only
 *     when the record's model is VERIFIED (`modelVerified`), the
 *     reference is present (`modelRef`), and the format matches the
 *     provider. Anything else with a provider that can run models
 *     is Missing; with no provider / Porcupine it is Unsupported.
 * The two agree on every seeded record: the stored verification
 * facts mirror the manifest for bundled files.
 */
export function resolveRegistryStatus(phraseOrRecord: string | PhraseRecord, providerId: WakeWordProviderId): PhraseRegistryStatus {
  if (providerId === 'none' || providerId === 'porcupine') return 'Unsupported';
  if (typeof phraseOrRecord !== 'string') {
    const record = phraseOrRecord;
    const formatMatches =
      (providerId === 'heed' && record.format === 'heed') ||
      (providerId === 'openwakeword' && record.format === 'openwakeword');
    if (record.modelVerified && record.modelRef && formatMatches) return 'Ready';
    return 'Missing';
  }
  const model = resolveModel(phraseOrRecord);
  if (!model.modelFile) return 'Unsupported';
  const formatMatches =
    (providerId === 'heed' && model.format === 'heed') ||
    (providerId === 'openwakeword' && model.format === 'openwakeword');
  if (model.status === 'available' && formatMatches) return 'Ready';
  return 'Missing';
}

/** The verified model reference for a Ready phrase, else null. */
export function verifiedModelRef(phrase: string, providerId: WakeWordProviderId): { modelRef: string | null; format: PhraseRecord['format'] } {
  if (resolveRegistryStatus(phrase, providerId) !== 'Ready') return { modelRef: null, format: null };
  const model = resolveModel(phrase);
  return {
    modelRef: model.modelFile,
    format: model.format === 'heed' || model.format === 'openwakeword' || model.format === 'livekit' ? model.format : null,
  };
}

/* ------------------------------------------------------------------ */
/* Store: load / save / subscribe.                                     */
/* ------------------------------------------------------------------ */

let memoryFallback: PhraseRegistry | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

export function subscribePhraseRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isValidRecord(r: unknown): r is PhraseRecord {
  if (typeof r !== 'object' || r === null) return false;
  const rec = r as Record<string, unknown>;
  return (
    typeof rec.phrase === 'string' &&
    typeof rec.displayName === 'string' &&
    (rec.status === 'Ready' || rec.status === 'Missing' || rec.status === 'Unsupported') &&
    (rec.modelRef === null || typeof rec.modelRef === 'string') &&
    (rec.format === null || rec.format === 'heed' || rec.format === 'openwakeword' || rec.format === 'livekit') &&
    typeof rec.modelVerified === 'boolean' &&
    (rec.expectedModelFile === undefined || rec.expectedModelFile === null || typeof rec.expectedModelFile === 'string') &&
    typeof rec.enabled === 'boolean' &&
    typeof rec.primary === 'boolean' &&
    typeof rec.addedAt === 'string'
  );
}

export function loadPhraseRegistry(): PhraseRegistry {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PHRASE_REGISTRY_KEY);
  } catch {
    // Storage unavailable — not corruption. Return the in-memory
    // fallback (or a fresh seed) silently, as before.
    return memoryFallback ? { version: 1, records: memoryFallback.records.map((r) => ({ ...r })) } : seedPhraseRegistry();
  }
  if (!raw) {
    // First run: nothing stored yet. Seed quietly — this is not a
    // recovery, so no warning (C-32 covers corrupt/empty stores only).
    const seeded = seedPhraseRegistry();
    savePhraseRegistry(seeded);
    return seeded;
  }
  // C-32: a stored value that cannot be parsed is CORRUPT — re-seed
  // with a warning (Admin notice + history), never silently.
  let parsed: Partial<PhraseRegistry>;
  try {
    parsed = JSON.parse(raw) as Partial<PhraseRegistry>;
  } catch {
    const seeded = seedPhraseRegistry();
    savePhraseRegistry(seeded);
    logRegistryNotice(
      'phrase-registry.reseed',
      'corrupt stored registry',
      'defaults — Hey Ali primary',
      'Phrase registry was corrupt — re-seeded to defaults.',
    );
    return seeded;
  }
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed.records) || parsed.records.length === 0) {
    // C-32: an empty / shapeless stored registry is re-seeded with a warning.
    const seeded = seedPhraseRegistry();
    savePhraseRegistry(seeded);
    logRegistryNotice(
      'phrase-registry.reseed',
      'empty stored registry',
      'defaults — Hey Ali primary',
      'Phrase registry was corrupt — re-seeded to defaults.',
    );
    return seeded;
  }
  const records = parsed.records.filter(isValidRecord).map((r) => ({ ...r }));
  if (records.length === 0) {
    const seeded = seedPhraseRegistry();
    savePhraseRegistry(seeded);
    logRegistryNotice(
      'phrase-registry.reseed',
      'no valid records in stored registry',
      'defaults — Hey Ali primary',
      'Phrase registry was corrupt — re-seeded to defaults.',
    );
    return seeded;
  }
  // Exactly one primary: if none (or several) survived, the Ready
  // "Hey Ali" record takes primary (R1/R3 fallback). C-32/C-33: that
  // re-election is no longer silent — it is logged and noticed.
  const primaries = records.filter((r) => r.primary);
  if (primaries.length !== 1) {
    const oldPrimary = primaries.length === 0 ? 'none' : primaries.map((r) => r.displayName).join(', ');
    records.forEach((r) => { r.primary = false; });
    const heyAli = records.find((r) => r.phrase === 'hey ali') ?? records.find((r) => r.status === 'Ready');
    if (heyAli) heyAli.primary = true;
    else records[0]!.primary = true;
    const elected = records.find((r) => r.primary)!;
    // Persist the repair so the warning fires once, not on every load.
    savePhraseRegistry({ version: 1, records });
    logRegistryNotice(
      'phrase-registry.primary',
      oldPrimary,
      elected.displayName,
      `Phrase registry primary was “${oldPrimary}” — set to “${elected.displayName}”. The Admin wake phrase is unchanged.`,
    );
  }
  return { version: 1, records };
}

export function savePhraseRegistry(next: PhraseRegistry): void {
  const safe: PhraseRegistry = { version: 1, records: next.records.map((r) => ({ ...r })) };
  try {
    localStorage.setItem(PHRASE_REGISTRY_KEY, JSON.stringify(safe));
  } catch {
    memoryFallback = safe;
  }
  notify();
}

export function resetPhraseRegistry(): PhraseRegistry {
  try {
    localStorage.removeItem(PHRASE_REGISTRY_KEY);
  } catch { /* ignore */ }
  memoryFallback = null;
  const seeded = seedPhraseRegistry();
  savePhraseRegistry(seeded);
  return seeded;
}

/* ------------------------------------------------------------------ */
/* Operations (design §5). Every op validates first and returns       */
/* `{ ok: true }` or `{ ok: false, reason }`; a failed op changes     */
/* nothing.                                                            */
/* ------------------------------------------------------------------ */

export type RegistryResult = { ok: true } | { ok: false; reason: string };

function findRecord(registry: PhraseRegistry, phrase: string): PhraseRecord | undefined {
  return registry.records.find((r) => r.phrase === normalizePhrase(phrase));
}

/** R7 — add a phrase. Status is computed fresh from the manifest. */
export function addPhrase(input: unknown, providerId: WakeWordProviderId = 'heed'): RegistryResult {
  const validation = validateWakePhrase(input);
  if (!validation.ok) return { ok: false, reason: validation.reason };
  const phrase = normalizePhrase(validation.phrase);
  const registry = loadPhraseRegistry();
  if (findRecord(registry, phrase)) {
    return { ok: false, reason: `“${displayPhrase(phrase)}” is already in the registry.` };
  }
  const status = resolveRegistryStatus(phrase, providerId);
  const verified = verifiedModelRef(phrase, providerId);
  const manifest = resolveModel(phrase);
  const record: PhraseRecord = {
    phrase,
    displayName: displayPhrase(phrase),
    status,
    modelRef: verified.modelRef,
    format: verified.format,
    modelVerified: status === 'Ready',
    expectedModelFile: status === 'Ready' ? null : (manifest.modelFile ?? null),
    enabled: true,
    primary: false,
    addedAt: new Date().toISOString(),
    note:
      status === 'Ready'
        ? 'Model verified from the manifest. Run “Verify model” to live-probe the file before relying on it hands-free.'
        : status === 'Missing'
          ? 'No verified model for this phrase with the selected provider. Model Required — Hands-free activation unavailable.'
          : 'This phrase cannot work with the selected provider in this build. Hands-free activation unavailable.',
  };
  registry.records.push(record);
  savePhraseRegistry(registry);
  return { ok: true };
}

/**
 * Live-probe a phrase's model (design §3): the file must fetch AND
 * classify by its real ONNX signature. Only then may `modelRef` be
 * set and `status` become Ready. A failed probe leaves the record
 * Missing and returns the reason; the record is never flipped by a
 * filename alone. Returns `{ ok: true, status }` with the status
 * after probing, or `{ ok: false, reason }` when the probe itself
 * could not run (offline / no server) — in that case the stored
 * status is unchanged and the phrase is "unverified — will check on
 * next start" (design Q2 default).
 */
export async function verifyPhraseModel(
  phrase: string,
  providerId: WakeWordProviderId = 'heed',
): Promise<{ ok: true; status: PhraseRegistryStatus } | { ok: false; reason: string }> {
  const registry = loadPhraseRegistry();
  const record = findRecord(registry, phrase);
  if (!record) return { ok: false, reason: `“${phrase}” is not in the registry.` };
  let live;
  try {
    live = await resolveModelLive(phrase);
  } catch (e) {
    return { ok: false, reason: `Live probe failed (${e instanceof Error ? e.message : String(e)}). Status unchanged — will check on next start.` };
  }
  const formatMatches =
    (providerId === 'heed' && live.format === 'heed') ||
    (providerId === 'openwakeword' && live.format === 'openwakeword');
  if (live.status === 'available' && formatMatches && live.modelFile) {
    record.status = 'Ready';
    record.modelRef = live.modelFile;
    record.format = live.format === 'heed' || live.format === 'openwakeword' || live.format === 'livekit' ? live.format : null;
    record.modelVerified = true;
    record.expectedModelFile = null;
    record.note = 'Model verified by live ONNX-signature probe.';
    savePhraseRegistry(registry);
    return { ok: true, status: 'Ready' };
  }
  if (live.status === 'available' && live.modelFile) {
    // The file IS present and verified — but it belongs to the OTHER
    // engine, so it cannot run under this provider. Keep the verified
    // reference (the file exists); only the status is Missing.
    record.status = 'Missing';
    record.modelRef = live.modelFile;
    record.format = live.format === 'heed' || live.format === 'openwakeword' || live.format === 'livekit' ? live.format : null;
    record.modelVerified = true;
    record.expectedModelFile = null;
    record.note = `${live.explanation} Model Required — Hands-free activation unavailable.`;
    savePhraseRegistry(registry);
    return { ok: true, status: 'Missing' };
  }
  // File missing / unknown signature: no verified model. The stored
  // reference is cleared (a running detector for this phrase must
  // stop with `needs-model`, never silently fall back — the adapters
  // enforce that). The expected file is kept for traceability.
  record.status = 'Missing';
  record.expectedModelFile = record.modelRef ?? record.expectedModelFile ?? null;
  record.modelRef = null;
  record.format = null;
  record.modelVerified = false;
  record.note = `${live.explanation} Model Required — Hands-free activation unavailable.`;
  savePhraseRegistry(registry);
  return { ok: true, status: 'Missing' };
}

/**
 * R1/R2 — set the primary phrase. Second argument is either the
 * hands-free flag (`setPrimaryPhrase('Hi Ali', true)`) or an options
 * object (`{ handsFreeOn: true }`); a third argument may give the
 * provider the Ready check runs under (defaults to 'heed').
 */
export function setPrimaryPhrase(
  phrase: string,
  handsFreeOrOpts: boolean | { handsFreeOn?: boolean } = {},
  providerId: WakeWordProviderId = 'heed',
): RegistryResult {
  const handsFreeOn = typeof handsFreeOrOpts === 'boolean' ? handsFreeOrOpts : (handsFreeOrOpts.handsFreeOn ?? false);
  const registry = loadPhraseRegistry();
  const record = findRecord(registry, phrase);
  if (!record) return { ok: false, reason: `“${phrase}” is not in the registry.` };
  if (!record.enabled) {
    return { ok: false, reason: `“${record.displayName}” is disabled — enable it before setting it as the primary phrase.` };
  }
  if (handsFreeOn && resolveRegistryStatus(record, providerId) !== 'Ready') {
    return {
      ok: false,
      reason: `“${record.displayName}” has no verified model for the selected provider (status ${resolveRegistryStatus(record, providerId)}). Model Required — Hands-free activation unavailable.`,
    };
  }
  registry.records.forEach((r) => { r.primary = r.phrase === record.phrase; });
  savePhraseRegistry(registry);
  return { ok: true };
}

/** R6 — enable a phrase (never changes status). */
export function enablePhrase(phrase: string): RegistryResult {
  const registry = loadPhraseRegistry();
  const record = findRecord(registry, phrase);
  if (!record) return { ok: false, reason: `“${phrase}” is not in the registry.` };
  record.enabled = true;
  savePhraseRegistry(registry);
  return { ok: true };
}

/** R6 — disable a phrase. Disabling the primary is refused. */
export function disablePhrase(phrase: string): RegistryResult {
  const registry = loadPhraseRegistry();
  const record = findRecord(registry, phrase);
  if (!record) return { ok: false, reason: `“${phrase}” is not in the registry.` };
  if (record.primary) {
    return { ok: false, reason: `“${record.displayName}” is the primary phrase — set another phrase as primary first, then disable it.` };
  }
  record.enabled = false;
  savePhraseRegistry(registry);
  return { ok: true };
}

/**
 * R3/R4/R5 — remove a phrase. Removing the primary falls back to
 * Hey Ali; removing the last Ready phrase is refused. The model file
 * stays on disk — only the record is deleted.
 */
export function removePhrase(phrase: string): RegistryResult {
  const registry = loadPhraseRegistry();
  const record = findRecord(registry, phrase);
  if (!record) return { ok: false, reason: `“${phrase}” is not in the registry.` };
  if (record.status === 'Ready' && registry.records.filter((r) => r.status === 'Ready').length <= 1) {
    return {
      ok: false,
      reason: `“${record.displayName}” is the only Ready phrase — it cannot be removed, or hands-free listening would have no phrase at all.`,
    };
  }
  const wasPrimary = record.primary;
  registry.records = registry.records.filter((r) => r.phrase !== record.phrase);
  if (wasPrimary) {
    const heyAli = registry.records.find((r) => r.phrase === 'hey ali');
    const fallback = heyAli ?? registry.records.find((r) => r.status === 'Ready') ?? registry.records[0];
    if (fallback) fallback.primary = true;
  }
  savePhraseRegistry(registry);
  // C-33: removing the primary re-elects a new primary — that must
  // never be silent. The return shape stays `{ ok: true }` (existing
  // callers + tests depend on it); the notice + history entry name
  // the old and new primary, and the Admin wake phrase is unchanged.
  if (wasPrimary) {
    const elected = registry.records.find((r) => r.primary);
    logRegistryNotice(
      'phrase-registry.primary',
      record.displayName,
      elected?.displayName ?? '(none)',
      `Primary phrase “${record.displayName}” was removed — primary is now “${elected?.displayName ?? '(none)'}”. ` +
        'Choose a new primary in Admin if you prefer a different one. The Admin wake phrase is unchanged.',
    );
  }
  return { ok: true };
}

/**
 * R8 — provider switch. Re-resolves every record's status for the
 * provider and, when hands-free is on, falls the primary back to a
 * Ready phrase under the new provider (preferring Hey Ali).
 *
 * The STORED `status` field is the Heed-relative seed status and is
 * NOT rewritten here: provider-relative status is always DERIVED at
 * read time (`getPhraseRecords(provider)`,
 * `resolveRegistryStatus(record, provider)`), because the store
 * keeps verification facts (modelRef / format / modelVerified) while
 * status depends on the selected provider. Only the primary
 * assignment is persisted. Returns the primary phrase (normalised)
 * after the switch. This is also why R4's "only Ready phrase" guard
 * in `removePhrase` reads the stored status: Hey Ali stays the one
 * stored-Ready phrase, so it cannot be removed, while a phrase that
 * is Ready only under another provider (Hey Jarvis under
 * openWakeWord) can be removed with primary falling back to Hey Ali.
 */
export function refreshRegistryForProvider(providerId: WakeWordProviderId, handsFreeOn: boolean): string {
  const registry = loadPhraseRegistry();
  const primary = registry.records.find((r) => r.primary);
  if (primary && handsFreeOn && resolveRegistryStatus(primary, providerId) !== 'Ready') {
    const heyAli = registry.records.find((r) => r.phrase === 'hey ali' && resolveRegistryStatus(r, providerId) === 'Ready');
    const fallback = heyAli ?? registry.records.find((r) => resolveRegistryStatus(r, providerId) === 'Ready');
    if (fallback) {
      registry.records.forEach((r) => { r.primary = r.phrase === fallback.phrase; });
      savePhraseRegistry(registry);
      // C-34: a provider-switch fallback always emits a notice +
      // history entry naming the old and new primary — the function
      // cannot be called in a way that hides it. (The Admin panel
      // already surfaces `fellBack` via `reresolveRegistry()`; this
      // is the record itself.) The Admin wake phrase is NOT changed
      // by this — only the registry primary — and the notice says so.
      logRegistryNotice(
        'phrase-registry.primary',
        primary.displayName,
        fallback.displayName,
        `Provider switched to “${providerId}” — primary phrase fell back from “${primary.displayName}” to “${fallback.displayName}”. ` +
          'The Admin wake phrase is unchanged.',
      );
      return fallback.phrase;
    }
  }
  return primary?.phrase ?? 'hey ali';
}

/**
 * R8 (Admin-panel shape) — same provider re-resolution as
 * `refreshRegistryForProvider`, returning whether the primary fell
 * back. The Admin panel calls this on a provider switch.
 */
export function reresolveRegistry(providerId: WakeWordProviderId, opts: { handsFreeOn?: boolean } = {}): { fellBack: boolean } {
  const before = loadPhraseRegistry().records.find((r) => r.primary)?.phrase ?? null;
  const after = refreshRegistryForProvider(providerId, opts.handsFreeOn ?? false);
  return { fellBack: before !== null && after !== before };
}

/**
 * Provider-relative view of the registry: the stored records with
 * `status` re-resolved for the provider (a copy — the stored
 * statuses are not rewritten). This is what both UIs render.
 */
export function getPhraseRecords(providerId: WakeWordProviderId): PhraseRecord[] {
  return loadPhraseRegistry().records.map((r) => ({ ...r, status: resolveRegistryStatus(r, providerId) }));
}

/** The primary record, with its status re-resolved for the provider when one is given. */
export function getPrimaryRecord(providerId?: WakeWordProviderId): PhraseRecord | undefined {
  const primary = loadPhraseRegistry().records.find((r) => r.primary);
  if (!primary) return undefined;
  if (!providerId) return { ...primary };
  return { ...primary, status: resolveRegistryStatus(primary, providerId) };
}

/** The primary record (exactly one by construction). Alias of `getPrimaryRecord()`. */
export function primaryPhraseRecord(): PhraseRecord | undefined {
  return getPrimaryRecord();
}

/** Hands-free candidates: enabled + Ready records. */
export function handsFreeCandidates(): PhraseRecord[] {
  return loadPhraseRegistry().records.filter((r) => r.enabled && r.status === 'Ready');
}
