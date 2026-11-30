// @ts-nocheck
/**
 * Action: dial_number — the dictated-number dial (backlog §Z, 19 Nov 2026).
 *
 * "Hey Ali, dial karo" → the user dictates digits → the agent reads
 * them back → "haan, done, yahi hai" → the agent dials. The read-back
 * IS the confirmation (no separate screen or button): this action
 * returns `needs_confirmation` with the read-back prompt until the
 * user confirms, and only then returns the `tel:` handoff. It NEVER
 * dials an unconfirmed or invalid number.
 *
 * This action is the direct-caller path (like call_contact): on
 * confirmation it dials through the native JSS dialer first (§AA
 * integration patch §3 — the number is already confirmed by the
 * §Z read-back, so this never asks again) and falls back to the
 * LOCAL `tel:` handoff (uncounted; see the module header) when
 * there is no native dialer. The voice turn flow
 * (conversation/turn.ts) is the counted path — it routes a confirmed
 * dial through the server's §W handoff endpoint (POST
 * /api/v1/social/whatsapp-1to1/handoff, kind 'call') so the daily
 * call counter is consumed exactly once, and falls back to this
 * local handoff only when the server cannot be reached at all. A
 * limit-hit confirmation returns the polite limit message with NO
 * handoff (turn.ts), never this action.
 *
 * ASYNC since the §AA patch: the confirmed branch awaits the native
 * dial, so run this action via `executeCommandAsync` / `processTurn`
 * (the sync `executeCommand` path reports async actions honestly
 * instead of running them). The read-back branch still only builds
 * the prompt; it returns the same `needs_confirmation` outcome.
 *
 * The action NEVER navigates on the web: the native call is tried
 * with a swallowed tel opener (so the web fallback below stays the
 * single navigation), and App performs the `window.location.href
 * = tel:` handoff (web — the dialer opens, the user taps call) or
 * the native dial (APK). The user talks himself — the agent never
 * speaks in the call, and no outcome ever claims the call connected.
 */
import { buildNumberHandoff, displayPhone, normalizePhoneForDial, phoneDigits, toTelUrl } from '../contacts/contacts';
import { findContactByPhone } from '../dial/phone-lookup';
import { parseDialledDigits } from '../dial/digits';
import { dialAskNumberReply, dialReadbackReply, dialInvalidReply } from '../command-engine/replies';
import { callDoneMessage } from './prompts';
import { isConfirmed, type ActionDefinition, type ActionOutcome } from './types';
import { dialNumberWithFallback } from '../../dialer/dialer';
import type { DialerLangVariant } from '../../dialer/dialer-strings';

/** Map the turn context language to a dialer string variant (same
 *  mapping as dialerLangOf in ./dialer-control). */
function dialerLangOf(ctx: { language?: string; variant?: string }): DialerLangVariant {
  if (ctx.language === 'ur' && ctx.variant === 'roman') return 'ur-roman';
  if (ctx.language === 'ur') return 'ur';
  if (ctx.language === 'pa') return 'pa';
  if (ctx.language === 'hi') return 'hi';
  if (ctx.language === 'ar') return 'ar';
  if (ctx.language === 'it') return 'it';
  return 'en';
}

export const dialNumberAction: ActionDefinition = {
  name: 'dial_number',
  intents: ['dial_number'],
  requiresConfirmation: true,
  confirmationPrompt: (cmd, language = 'en', variant = 'script') => {
    if (cmd.kind !== 'dial_number' || !cmd.digits) return dialAskNumberReply(language, variant);
    return dialReadbackReply(cmd.digits, null, language, variant);
  },
  local: true,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'dial_number') return { status: 'invalid', message: 'Not a dial_number command.' };
    if (!cmd.digits) {
      return { status: 'invalid', message: dialAskNumberReply(ctx.language, ctx.variant) };
    }
    // Re-validate: a direct caller may pass anything — only a real
    // 7–15 digit number is ever read back or dialled.
    const parsed = parseDialledDigits(cmd.digits);
    if (!parsed.ok) {
      return { status: 'invalid', message: dialInvalidReply(ctx.language, ctx.variant) };
    }
    const digits = parsed.digits;
    const contact = findContactByPhone(ctx.contacts, digits);
    const shown = displayPhone(digits);
    if (!isConfirmed(ctx, 'dial_number', cmd)) {
      const prompt = dialReadbackReply(digits, contact?.name ?? null, ctx.language, ctx.variant);
      return {
        status: 'needs_confirmation',
        message: prompt,
        prompt,
        pending: { action: 'dial_number', prompt, cmd, createdAt: Date.now() },
      };
    }
    // Confirmed: try the native dial FIRST (§AA patch §3 — the
    // number is already confirmed by the §Z read-back, so this never
    // asks again). The tel opener is swallowed here so the web
    // fallback below stays the single navigation: on the web (or
    // when JSS is not the default dialer) dialNumberWithFallback
    // reports the tel-fallback and this branch falls through to the
    // existing tel: handoff unchanged. Only a dial the native side
    // actually placed (native-place-call, or the system dialer for
    // an emergency number) returns early — with no telUrl, so App
    // does not navigate a second time.
    const lang = dialerLangOf(ctx);
    const native = await dialNumberWithFallback(digits, { openTelUrl: () => {} }, lang);
    if (native.dialled && (native.method === 'native-place-call' || native.method === 'system-dialer')) {
      const displayName = contact?.name ?? digits;
      return {
        status: 'done_locally',
        message: native.note ?? 'Dialling through the JSS dialer.',
        channel: 'dialpad',
        contactName: displayName,
        phone: normalizePhoneForDial(digits, ctx.diallingDefault),
      };
    }
    // Otherwise fall through to the existing tel: handoff unchanged
    // (web build, or JSS not the default dialer — the tel fallback
    // above was swallowed, so App performs the one navigation).
    const handoff = buildNumberHandoff(digits, 'dialpad', ctx.diallingDefault);
    if (!handoff.ok) {
      return { status: 'invalid', message: handoff.reason };
    }
    const displayName = contact?.name ?? digits;
    return {
      status: 'done_locally',
      message: callDoneMessage(displayName, shown, ctx.language, ctx.variant),
      telUrl: toTelUrl(digits, ctx.diallingDefault),
      handoffUrl: handoff.url,
      channel: 'dialpad',
      contactName: displayName,
      phone: normalizePhoneForDial(digits, ctx.diallingDefault),
    };
  },
};

/** Digits-only check for direct callers (re-exported for tests). */
export function isDialableDigits(value: string): boolean {
  const d = phoneDigits(value);
  return d.length >= 7 && d.length <= 15;
}
