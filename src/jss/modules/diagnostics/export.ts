// @ts-nocheck
/**
 * Exportable diagnostics report (Stream S9, ULTIMATE MASTER §9.2).
 *
 * Builds a JSON diagnostics report and downloads it client-side (Blob
 * download). NOTHING is uploaded anywhere — there is no server call in
 * this module, by construction.
 *
 * Contents: app version, provider, phrase + model file + checksum,
 * applied config (threshold/cooldown/D2/confirmation/VAD/gain/
 * constraints-actual), settings VALUES (not the raw localStorage dump),
 * pipeline stage snapshots (§9.1), detector events (full in-memory
 * list, cap stated), config-change history (cap stated), error log
 * (cap stated), conversation turns ONLY if the user opted in.
 *
 * EXCLUDED, always:
 * - Secrets: any field whose key matches *key/*token/*secret/*password*
 *   is redacted by construction, and the exporter REFUSES to run if it
 *   finds a secret-bearing value in its inputs (it throws — it never
 *   silently ships a redacted report and pretends it is complete).
 * - PII beyond what the user already sees on screen: contact phone
 *   numbers are included ONLY when the caller passes
 *   `contacts: { include: true }` (default off).
 * - Calibration audio is NEVER included — only the sample count.
 * - Raw audio is never stored by this app and never exported.
 *
 * Caps stated in the report: detector events 50, error log 100,
 * config-change history 100, conversation turns 20 — each with an
 * "oldest N dropped" count where the underlying store can know it
 * (detector events + error log count drops; the config-change-history
 * store does not count drops, so its count is reported as unknown).
 *
 * The integration stream owns calling `buildDiagnosticsReport` with the
 * live values and wiring the Settings → Diagnostics → "Export report"
 * button; this module only builds + downloads the report.
 */
import { DETECTOR_EVENT_MAX_ENTRIES, getDetectorEventsDroppedCount, listDetectorEvents } from '../wake-word/detector-events';
import type { DetectorEvent } from '../wake-word/detector-events';
import { CONFIG_CHANGE_HISTORY_MAX_ENTRIES, listConfigChanges } from '../settings/config-change-history';
import type { ConfigChangeEntry } from '../settings/config-change-history';
import { ERROR_LOG_MAX_ENTRIES, getErrorLogDroppedCount, listErrorLog } from '../privacy/error-log';
import type { ErrorLogEntry } from '../privacy/error-log';
import type { PipelineStageSnapshot } from './stages';

/** Keep in sync with `package.json` "version". */
export const APP_VERSION = '0.1.0';
export const APP_NAME = 'ali-ai-voice-agent';

/** Named caps, stated verbatim in every report (design §9.2). */
export const DIAGNOSTICS_DETECTOR_EVENT_CAP = DETECTOR_EVENT_MAX_ENTRIES;
export const DIAGNOSTICS_ERROR_LOG_CAP = ERROR_LOG_MAX_ENTRIES;
export const DIAGNOSTICS_CONFIG_HISTORY_CAP = CONFIG_CHANGE_HISTORY_MAX_ENTRIES;
/** Conversation turns cap (design §5.5 / decision Q12: 20 turns). */
export const DIAGNOSTICS_CONVERSATION_MAX_TURNS = 20;

/** A key matching this pattern is treated as secret-bearing. */
export const SECRET_KEY_PATTERN = /(key|token|secret|password)/i;

/** One conversation turn, as the conversation store holds it. */
export interface DiagnosticsConversationTurn {
  id?: string;
  at: number;
  role: 'user' | 'assistant';
  text: string;
  lang?: string;
  intent?: string;
  action?: string;
  source?: string;
}

/** One contact, as the contacts store holds it. Included only with opt-in. */
export interface DiagnosticsContact {
  id?: string;
  name: string;
  phone: string;
  lang?: string;
}

/** Applied live config, as reported by the running detector + mic chain. */
export interface DiagnosticsAppliedConfig {
  threshold?: number | null;
  cooldownMs?: number | null;
  d2?: { enabled: boolean; flatLo: number; flatHi: number; modThresholdDb: number } | null;
  confirmationBar?: number | null;
  vad?: Record<string, unknown> | null;
  gain?: number | null;
  /** Constraints ACTUALLY applied by the browser (track.getSettings()), not requested values. */
  constraintsActual?: Record<string, unknown> | null;
}

export interface DiagnosticsReportInput {
  provider?: {
    id?: string | null;
    phrase?: string | null;
    modelFile?: string | null;
    modelChecksum?: string | null;
    modelVersion?: string | null;
  };
  appliedConfig?: DiagnosticsAppliedConfig;
  /** Settings VALUES (already-read, validated values) — never a raw localStorage dump. */
  settings?: Record<string, unknown>;
  stages?: PipelineStageSnapshot[];
  /** Defaults to the live in-memory detector-event list. */
  detectorEvents?: DetectorEvent[];
  /** Defaults to the store's drop counter. Pass null when unknown. */
  detectorEventsDropped?: number | null;
  /** Defaults to the live persisted config-change history. */
  configChangeHistory?: ConfigChangeEntry[];
  /**
   * The config-change-history store does not count drops, so this is
   * null (unknown) unless the caller can supply a real count.
   */
  configChangeHistoryDropped?: number | null;
  /** Defaults to the live persisted error log. */
  errorLog?: ErrorLogEntry[];
  /** Defaults to the store's drop counter (this session). */
  errorLogDropped?: number | null;
  /**
   * Conversation turns. `optedIn: false` (the default) means the
   * report says "conversation excluded (not stored)" and no turn text
   * is included, even if `turns` were passed by mistake.
   */
  conversation?: { optedIn: boolean; turns?: DiagnosticsConversationTurn[] };
  /** Contacts. `include: false` (the default) excludes phone numbers. */
  contacts?: { include: boolean; contacts?: DiagnosticsContact[] };
  /** Calibration-audio sample COUNT only — audio is never included. */
  calibrationSampleCount?: number;
  /**
   * TXS / Tempo connection state (Stream 8). Booleans + per-contract
   * availability states ONLY — the TXS access token itself must NEVER
   * be passed here (it is included in the secret scan below, so a
   * token smuggled in refuses the export instead of shipping).
   */
  txs?: {
    signedIn?: boolean;
    contracts?: Array<{
      contract: string;
      home: string;
      txsAction: string | null;
      state: string;
      detail: string;
      blockedByMigration?: string;
    }>;
  };
  generatedAt?: number;
}

export interface DiagnosticsReport {
  generatedAt: number;
  app: { name: string; version: string };
  provider: {
    id: string | null;
    phrase: string | null;
    modelFile: string | null;
    modelChecksum: string | null;
    modelVersion: string | null;
  };
  appliedConfig: DiagnosticsAppliedConfig;
  settings: Record<string, unknown>;
  pipelineStages: PipelineStageSnapshot[];
  detectorEvents: {
    cap: number;
    entries: DetectorEvent[];
    oldestDropped: number | null;
    note: string;
  };
  configChangeHistory: {
    cap: number;
    entries: ConfigChangeEntry[];
    oldestDropped: number | null;
    note: string;
  };
  errorLog: {
    cap: number;
    entries: ErrorLogEntry[];
    oldestDropped: number | null;
    note: string;
  };
  conversation: {
    included: boolean;
    cap: number;
    turns: DiagnosticsConversationTurn[];
    oldestDropped: number | null;
    note: string;
  };
  contacts: {
    included: boolean;
    contacts: DiagnosticsContact[];
    note: string;
  };
  calibrationAudio: {
    included: false;
    samples: number;
    note: string;
  };
  /** TXS / Tempo connection (Stream 8): no token, ever — only whether one is present + per-contract states. */
  txs: {
    signedIn: boolean;
    contracts: Array<{
      contract: string;
      home: string;
      txsAction: string | null;
      state: string;
      detail: string;
      blockedByMigration?: string;
    }>;
    note: string;
  };
  caps: {
    detectorEvents: number;
    errorLog: number;
    configChangeHistory: number;
    conversationTurns: number;
  };
}

export class DiagnosticsExportRefusedError extends Error {
  readonly secretPaths: string[];
  constructor(secretPaths: string[]) {
    super(
      `Diagnostics export refused: secret-bearing field(s) found at ${secretPaths.join(', ')} — ` +
        'the report was not built. Remove the secret value and try again.',
    );
    this.name = 'DiagnosticsExportRefusedError';
    this.secretPaths = secretPaths;
  }
}

/** Paths of secret-keyed fields holding a real (non-empty) value. */
export function findSecretPaths(value: unknown, path = '$'): string[] {
  const found: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((item, i) => found.push(...findSecretPaths(item, `${path}[${i}]`)));
    return found;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const childPath = `${path}.${key}`;
      if (
        SECRET_KEY_PATTERN.test(key) &&
        ((typeof child === 'string' && child.length > 0) ||
          (typeof child === 'number' && Number.isFinite(child)))
      ) {
        found.push(childPath);
      }
      found.push(...findSecretPaths(child, childPath));
    }
  }
  return found;
}

/**
 * Deep-clone `value`, replacing every secret-keyed field with the literal
 * string "[REDACTED]". Defence-in-depth for the assembled report; the
 * builder refuses outright when the INPUTS contain a secret value, so
 * this should never have anything left to redact.
 */
export function redactSecrets<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item)) as T;
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] =
        SECRET_KEY_PATTERN.test(key) && child !== null && child !== undefined
          ? '[REDACTED]'
          : redactSecrets(child);
    }
    return out as T;
  }
  return value;
}

/**
 * Build the diagnostics report. Throws `DiagnosticsExportRefusedError`
 * if any input carries a secret-bearing value — the report is never
 * built in that case. Never uploads anything; the result is plain data
 * for `downloadDiagnosticsReport` / `serializeDiagnosticsReport`.
 */
export function buildDiagnosticsReport(input: DiagnosticsReportInput = {}): DiagnosticsReport {
  const secretPaths = findSecretPaths({
    provider: input.provider ?? {},
    appliedConfig: input.appliedConfig ?? {},
    settings: input.settings ?? {},
    stages: input.stages ?? [],
    conversation: input.conversation?.optedIn ? (input.conversation.turns ?? []) : [],
    contacts: input.contacts?.include ? (input.contacts.contacts ?? []) : [],
    txs: input.txs ?? {},
  });
  if (secretPaths.length > 0) {
    throw new DiagnosticsExportRefusedError(secretPaths);
  }

  const detectorEvents = input.detectorEvents ?? listDetectorEvents();
  const detectorEventsDropped =
    input.detectorEventsDropped !== undefined ? input.detectorEventsDropped : getDetectorEventsDroppedCount();
  const configChangeHistory = input.configChangeHistory ?? listConfigChanges();
  const errorLog = input.errorLog ?? listErrorLog();
  const errorLogDropped =
    input.errorLogDropped !== undefined ? input.errorLogDropped : getErrorLogDroppedCount();

  const conversationOptedIn = input.conversation?.optedIn === true;
  const conversationTurns = conversationOptedIn ? (input.conversation?.turns ?? []) : [];
  const conversationKept = conversationTurns.slice(-DIAGNOSTICS_CONVERSATION_MAX_TURNS);
  const conversationDropped = Math.max(0, conversationTurns.length - conversationKept.length);

  const contactsIncluded = input.contacts?.include === true;
  const contacts = contactsIncluded ? (input.contacts?.contacts ?? []) : [];

  const report: DiagnosticsReport = {
    generatedAt: input.generatedAt ?? Date.now(),
    app: { name: APP_NAME, version: APP_VERSION },
    provider: {
      id: input.provider?.id ?? null,
      phrase: input.provider?.phrase ?? null,
      modelFile: input.provider?.modelFile ?? null,
      modelChecksum: input.provider?.modelChecksum ?? null,
      modelVersion: input.provider?.modelVersion ?? null,
    },
    appliedConfig: input.appliedConfig ?? {},
    settings: input.settings ?? {},
    pipelineStages: input.stages ?? [],
    detectorEvents: {
      cap: DIAGNOSTICS_DETECTOR_EVENT_CAP,
      entries: detectorEvents,
      oldestDropped: detectorEventsDropped,
      note:
        detectorEventsDropped !== null && detectorEventsDropped > 0
          ? `Oldest ${detectorEventsDropped} entr${detectorEventsDropped === 1 ? 'y' : 'ies'} dropped (cap ${DIAGNOSTICS_DETECTOR_EVENT_CAP}) — showing the most recent ${detectorEvents.length}.`
          : `Cap ${DIAGNOSTICS_DETECTOR_EVENT_CAP} entries; no entries dropped.`,
    },
    configChangeHistory: {
      cap: DIAGNOSTICS_CONFIG_HISTORY_CAP,
      entries: configChangeHistory,
      oldestDropped: input.configChangeHistoryDropped ?? null,
      note:
        input.configChangeHistoryDropped !== undefined && input.configChangeHistoryDropped !== null
          ? `Oldest ${input.configChangeHistoryDropped} entries dropped (cap ${DIAGNOSTICS_CONFIG_HISTORY_CAP}).`
          : `Cap ${DIAGNOSTICS_CONFIG_HISTORY_CAP} entries; the history store does not count dropped entries, so the dropped count is unknown.`,
    },
    errorLog: {
      cap: DIAGNOSTICS_ERROR_LOG_CAP,
      entries: errorLog,
      oldestDropped: errorLogDropped,
      note:
        errorLogDropped !== null && errorLogDropped > 0
          ? `Oldest ${errorLogDropped} entr${errorLogDropped === 1 ? 'y' : 'ies'} dropped this session (cap ${DIAGNOSTICS_ERROR_LOG_CAP}) — showing the most recent ${errorLog.length}.`
          : `Cap ${DIAGNOSTICS_ERROR_LOG_CAP} entries; no entries dropped this session.`,
    },
    conversation: {
      included: conversationOptedIn,
      cap: DIAGNOSTICS_CONVERSATION_MAX_TURNS,
      turns: conversationKept,
      oldestDropped: conversationOptedIn ? conversationDropped : null,
      note: conversationOptedIn
        ? conversationDropped > 0
          ? `Conversation persisted by user opt-in; oldest ${conversationDropped} turns dropped (cap ${DIAGNOSTICS_CONVERSATION_MAX_TURNS}).`
          : `Conversation persisted by user opt-in (cap ${DIAGNOSTICS_CONVERSATION_MAX_TURNS} turns).`
        : 'conversation excluded (not stored)',
    },
    contacts: {
      included: contactsIncluded,
      contacts,
      note: contactsIncluded
        ? 'Contact phone numbers included by explicit user opt-in ("include contacts").'
        : 'Contacts excluded — phone numbers are included only if the user ticks "include contacts".',
    },
    calibrationAudio: {
      included: false,
      samples: input.calibrationSampleCount ?? 0,
      note: 'Calibration audio is never included in a diagnostics report — only the sample count.',
    },
    txs: {
      signedIn: input.txs?.signedIn ?? false,
      contracts: input.txs?.contracts ?? [],
      note: 'TXS access token is never included — only whether one is present this session, plus the per-contract availability state (available / needs_sign_in / not_available / not_connected).',
    },
    caps: {
      detectorEvents: DIAGNOSTICS_DETECTOR_EVENT_CAP,
      errorLog: DIAGNOSTICS_ERROR_LOG_CAP,
      configChangeHistory: DIAGNOSTICS_CONFIG_HISTORY_CAP,
      conversationTurns: DIAGNOSTICS_CONVERSATION_MAX_TURNS,
    },
  };

  // Defence-in-depth: redact anything secret-shaped that slipped through.
  return redactSecrets(report);
}

/** Serialise a built report to JSON (2-space indent). */
export function serializeDiagnosticsReport(report: DiagnosticsReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Download a built report as a JSON file (client-side Blob download, no
 * upload). Returns the filename used. Throws when the browser download
 * primitives are unavailable (e.g. a non-DOM test environment).
 */
export function downloadDiagnosticsReport(report: DiagnosticsReport, filename?: string): string {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Diagnostics download is unavailable in this environment (no DOM Blob download).');
  }
  const name =
    filename ??
    `ali-ai-voice-agent-diagnostics-${new Date(report.generatedAt).toISOString().replace(/[:.]/g, '-')}.json`;
  const blob = new Blob([serializeDiagnosticsReport(report)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return name;
}
