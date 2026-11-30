// @ts-nocheck
/**
 * Admin-defined custom commands — client-side matcher (migration v26,
 * 19 Nov 2026; backlog §AC-B).
 *
 * An admin defines trigger phrases -> a canned reply in the Admin
 * Panel (Feature Manager). The client loads the ENABLED commands
 * from GET /api/v1/custom-commands and this matcher is consulted by
 * the turn flow BEFORE the KB/API layers — but AFTER local actions,
 * so a real local intent always wins over a custom phrase (see
 * docs/ac-integration-b.md for the exact hook point in turn.ts).
 *
 * MATCH RULES (same normalisation as findCustomCommand in
 * server/lib/feature-manager.js):
 * - Normalise: lowercase, strip punctuation, collapse spaces.
 *   Urdu/Arabic-script letters are kept (Unicode \p{L}).
 * - Exact match of the whole input wins; otherwise the input
 *   starting with a trigger phrase + a space wins (a command with
 *   trailing words still matches).
 * - Longest matching trigger wins when several match.
 * - Disabled commands are never passed in here — the loader only
 *   returns enabled ones — but matchCustomCommand also skips any
 *   command with enabled === false when the flag is present.
 *
 * A custom command can only ANSWER with a canned reply the admin
 * wrote. It cannot run a new native capability, call a provider, or
 * change state — that still needs a code build.
 */

/** Answer-layer label for a custom-command reply (travels on the turn outcome). */
export const CUSTOM_COMMAND_ANSWER_LAYER = 'custom-command';

export interface CustomCommand {
  id: string;
  /** Trigger phrases (1-10), as the admin wrote them. */
  triggers: string[];
  /** The canned reply the admin wrote. */
  reply: string;
  /** When present and false, the command never matches. */
  enabled?: boolean;
}

export interface CustomCommandMatch {
  command: CustomCommand;
  /** The trigger phrase that matched, as the admin wrote it. */
  trigger: string;
  /** The canned reply to speak/show. */
  reply: string;
}

/** Normalise text for matching: lowercase, strip punctuation, collapse spaces. */
export function normalizeTriggerText(text: string): string {
  if (typeof text !== 'string') return '';
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Find the best matching custom command for the user's text, or null.
 * Exact match wins over a prefix match; among equal kinds the
 * longest trigger wins.
 */
export function matchCustomCommand(
  text: string,
  commands: readonly CustomCommand[],
): CustomCommandMatch | null {
  const norm = normalizeTriggerText(text);
  if (!norm) return null;
  let best: CustomCommandMatch | null = null;
  let bestLen = -1;
  let bestExact = false;
  for (const command of commands) {
    if (!command || command.enabled === false) continue;
    if (!Array.isArray(command.triggers)) continue;
    for (const trigger of command.triggers) {
      const t = normalizeTriggerText(trigger);
      if (!t) continue;
      const exact = norm === t;
      const prefix = !exact && norm.startsWith(`${t} `);
      if (!exact && !prefix) continue;
      // An exact match always beats a prefix match; otherwise longest wins.
      if (best && !exact && bestExact) continue;
      if (best && exact === bestExact && t.length <= bestLen) continue;
      best = { command, trigger, reply: command.reply };
      bestLen = t.length;
      bestExact = exact;
    }
  }
  return best;
}

/** True when the text matches any enabled custom command (gate helper for callers that only need a boolean). */
export function hasCustomCommandMatch(text: string, commands: readonly CustomCommand[]): boolean {
  return matchCustomCommand(text, commands) !== null;
}
