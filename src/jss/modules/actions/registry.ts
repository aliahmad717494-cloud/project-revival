// @ts-nocheck
/**
 * Action registry — DATA-DRIVEN (ULTIMATE MASTER §8.1, Stream S4/S8).
 * Replaces the old switch in this file.
 *
 * Each action is its own module under `src/modules/actions/` exporting
 * one `ActionDefinition`; this module registers each one once at
 * startup. Adding an action is adding a file + one `registerAction`
 * call below. `executeCommand` looks the action up by intent kind —
 * an unknown kind returns `invalid`, never a guessed action.
 *
 * The 9 TXS contracts stay as the PAYLOAD VALIDATION layer
 * (`integration/contracts.ts`, unchanged in shape): each TXS action
 * builds + validates its contract payload before any transport.
 *
 * COMPATIBILITY (kept deliberately — App.tsx + `tests/actions.test.ts`
 * call this synchronously):
 * - `executeCommand(cmd, ctx?)` is SYNCHRONOUS and returns
 *   `ActionOutcome`. Every built-in action runs synchronously (they
 *   are all local). A future async action returns a Promise from
 *   `run()` and must be executed via `executeCommandAsync`; the sync
 *   path reports that honestly instead of hanging.
 * - `executeCommand(cmd)` with no context builds a default context
 *   (fresh conversation, real contact store, no AI, no TTS, English).
 */
import type { ParsedCommand } from '../command-engine/parser';
import { createConversationContext, type ConversationContext } from '../conversation/context';
import { contactStore, DEFAULT_DIALLING_CODE, type ContactStore } from '../contacts/contacts';
import type { AiProviderClient } from '../ai/types';
import { addContactAction } from './add-contact';
import { callContactAction } from './call-contact';
import { createCalendarEventAction } from './create-calendar-event';
import { createReminderAction } from './create-reminder';
import { createTaskAction } from './create-task';
import { getDailySummaryAction } from './get-daily-summary';
import { getTxsOverviewAction } from './get-txs-overview';
import { getDateAction } from './get-date';
import { getFuelPriceAction } from './get-fuel-price';
import { youtubeSearchAction } from './youtube-search';
import { getPrayerTimesAction } from './get-prayer-times';
import { getTimeAction } from './get-time';
import { getWeatherAction } from './get-weather';
import { getDollarPriceAction } from './get-dollar-price';
import { getQiblaDirectionAction } from './get-qibla-direction';
import { getSilverPriceAction } from './get-silver-price';
import { getBrentPriceAction } from './get-brent-price';
import { openAppAction } from './open-app';
import { greetingAction } from './greeting';
import { setAlarmAction } from './set-alarm';
import { startFocusAction } from './start-focus';
import { stopAction } from './stop';
import { waitAction } from './wait';
import { whatsapp1to1Action } from './whatsapp-1to1';
import { whatsappMessagesAction } from './whatsapp-messages';
import { dialNumberAction } from './dial-number';
import { scrollFeedAction } from './scroll-feed';
import { dialerControlAction } from './dialer-control';
import { TOOLS_S2_ACTIONS } from './tools-s2-registry';
import { TOOLS_S3_ACTIONS } from './tools-s3-registry';
import { TOOLS_S4_ACTIONS } from './tools-s4-registry';
import { TOOLS_S5_ACTIONS } from './tools-s5-registry';
import { TOOLS_S6_ACTIONS } from './tools-s6-registry';
import { NAVIGATION_ACTIONS } from './navigation';
import type { ActionContext, ActionDefinition, ActionOutcome } from './types';

export type { ActionContext, ActionDefinition, ActionOutcome } from './types';

const byName = new Map<string, ActionDefinition>();
const byIntent = new Map<string, ActionDefinition>();

/**
 * Register one action definition. Called once per action module at
 * startup (below). Re-registering the SAME definition object is a
 * no-op; registering a DIFFERENT definition under an existing name
 * throws — a name collision must fail loudly, never silently replace
 * an action.
 */
export function registerAction(def: ActionDefinition): void {
  const existing = byName.get(def.name);
  if (existing === def) return;
  if (existing) {
    throw new Error(`Action “${def.name}” is already registered by a different definition.`);
  }
  for (const intent of def.intents) {
    const clash = byIntent.get(intent);
    if (clash && clash !== def) {
      throw new Error(`Intent “${intent}” is already handled by action “${clash.name}” — cannot also register “${def.name}”.`);
    }
  }
  byName.set(def.name, def);
  for (const intent of def.intents) byIntent.set(intent, def);
}

/** All registered actions (registration order). */
export function listActions(): ActionDefinition[] {
  return [...byName.values()];
}

/** The action that handles an intent kind, or undefined. */
export function getActionForIntent(kind: ParsedCommand['kind']): ActionDefinition | undefined {
  return byIntent.get(kind);
}

/** The action registered under a name, or undefined. */
export function getAction(name: string): ActionDefinition | undefined {
  return byName.get(name);
}

export function createDefaultActionContext(partial: Partial<ActionContext> = {}): ActionContext {
  return {
    conversation: createConversationContext(),
    contacts: contactStore,
    ai: null,
    tts: null,
    language: 'en',
    variant: 'script',
    diallingDefault: DEFAULT_DIALLING_CODE,
    confirmation: null,
    ...partial,
  };
}

function isThenable(value: unknown): value is Promise<ActionOutcome> {
  return (
    typeof value === 'object' && value !== null &&
    'then' in (value as Record<string, unknown>) &&
    typeof (value as Record<string, unknown>).then === 'function'
  );
}

/**
 * Execute a parsed command through the registry (synchronous path).
 * Unknown kind ⇒ `invalid` (never guessed). `unknown` ⇒ `invalid`.
 * Greeting ⇒ `saved_locally` (no action needed).
 */
export function executeCommand(cmd: ParsedCommand, ctx: ActionContext = createDefaultActionContext()): ActionOutcome {
  if (cmd.kind === 'unknown') {
    return { status: 'invalid', message: 'Could not parse a command from that speech.' };
  }
  const def = byIntent.get(cmd.kind);
  if (!def) {
    return { status: 'invalid', message: 'No action mapped for that command.' };
  }
  const result = def.run(cmd, ctx);
  if (isThenable(result)) {
    return {
      status: 'invalid',
      message: `Action “${def.name}” is asynchronous — use executeCommandAsync for it.`,
    };
  }
  return result;
}

/** Async path for actions whose `run()` returns a Promise. */
export async function executeCommandAsync(
  cmd: ParsedCommand,
  ctx: ActionContext = createDefaultActionContext(),
): Promise<ActionOutcome> {
  if (cmd.kind === 'unknown') {
    return { status: 'invalid', message: 'Could not parse a command from that speech.' };
  }
  const def = byIntent.get(cmd.kind);
  if (!def) {
    return { status: 'invalid', message: 'No action mapped for that command.' };
  }
  return def.run(cmd, ctx);
}

/* ------------------------------------------------------------------ */
/* Built-in actions — one registerAction call per action module.       */
/* ------------------------------------------------------------------ */

registerAction(createTaskAction);
registerAction(createReminderAction);
registerAction(setAlarmAction);
registerAction(createCalendarEventAction);
registerAction(getWeatherAction);
registerAction(getDollarPriceAction);
registerAction(getQiblaDirectionAction);
registerAction(getSilverPriceAction);
registerAction(getBrentPriceAction);
registerAction(openAppAction);
registerAction(getFuelPriceAction);
registerAction(youtubeSearchAction);
registerAction(startFocusAction);
registerAction(getDailySummaryAction);
registerAction(getTxsOverviewAction);
registerAction(getPrayerTimesAction);
registerAction(greetingAction);
registerAction(stopAction);
registerAction(waitAction);
registerAction(getTimeAction);
registerAction(getDateAction);
registerAction(callContactAction);
registerAction(addContactAction);
registerAction(whatsapp1to1Action);
registerAction(whatsappMessagesAction);
registerAction(dialNumberAction);
registerAction(scrollFeedAction);
registerAction(dialerControlAction);

// [§AG, 20 Nov 2026] 100 tools — one registerAction per new action.
// set_alarm / start_focus are already registered above (NOT in the
// S2 array — the stream edited them in place instead of duplicating).
for (const action of TOOLS_S2_ACTIONS) registerAction(action);
for (const action of TOOLS_S3_ACTIONS) registerAction(action);
for (const action of TOOLS_S4_ACTIONS) registerAction(action);
for (const action of TOOLS_S5_ACTIONS) registerAction(action);
for (const action of TOOLS_S6_ACTIONS) registerAction(action);

// [Master Upgrade, Phase 5 — Worker D] Hey Ali live GPS navigation.
for (const action of NAVIGATION_ACTIONS) registerAction(action);

// Re-exported for callers that type against the context shape.
export type { ConversationContext, ContactStore, AiProviderClient };
