// @ts-nocheck
/** Action: call_contact — the `tel:` dialer handoff (design §8.2).
 *
 * Flow: (1) look the name up (exact → case-insensitive → single
 * unambiguous prefix; two matches ⇒ "which one?", never a guess);
 * (2) CONFIRMATION ALWAYS — read back the NAME ONLY, wait for yes/no
 * (voice AND visual: the action returns `needs_confirmation` with the
 * prompt; the visual button is the integration stream's job). §AB
 * number-on-ask (19 Nov 2026, Ali, binding): the number is revealed
 * ONLY when the client explicitly asks for it ("number kya hai?" /
 * "number batao"); it is visible in the dialer once confirmed and in
 * the done message afterwards.
 * (3) on yes, return `{ type: 'dial', telUrl }` — App performs the
 * `window.location.href = tel:` handoff. THIS MODULE NEVER NAVIGATES.
 * The outcome is `done_locally` with the honest note that the call
 * itself is handled by the phone and the app cannot hear whether it
 * connected. No in-app VoIP, no call recording, no call-state
 * detection — the browser cannot tell the app whether the call
 * connected, and this module never claims otherwise.
 *
 * §AB (19 Nov 2026, coordinator): the confirmation prompt and the
 * ambiguous list are now NAME ONLY. The daily call counter is NOT
 * consumed here: this action is synchronous and never POSTs — the
 * voice turn flow (turn.ts) consumes the §W counter when it completes
 * a confirmed call through the server handoff endpoint. Direct
 * callers of this action get the local handoff only.
 */
import { displayPhone, normalizePhoneForDial, toTelUrl } from '../contacts/contacts';
import { ambiguousContactMessage, callConfirmationPrompt, callDoneMessage, contactNotFoundMessage } from './prompts';
import { isConfirmed, type ActionDefinition, type ActionOutcome } from './types';

export const callContactAction: ActionDefinition = {
  name: 'call_contact',
  intents: ['call_contact'],
  requiresConfirmation: true,
  confirmationPrompt: (cmd, language = 'en', variant = 'script') => {
    if (cmd.kind !== 'call_contact') return '';
    // Without a resolved contact there is no number to read back — the
    // generic prompt names the contact only; run() builds the full
    // read-back once the contact is found.
    return callConfirmationPrompt(cmd.name, '+92', language, variant);
  },
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if (cmd.kind !== 'call_contact') return { status: 'invalid', message: 'Not a call_contact command.' };
    const lookup = ctx.contacts.lookup(cmd.name);
    if (lookup.kind === 'not-found') {
      return { status: 'invalid', message: contactNotFoundMessage(cmd.name, ctx.language, ctx.variant) };
    }
    if (lookup.kind === 'ambiguous') {
      // §AB number-on-ask: list every match by NAME ONLY, so the
      // caller picks by name (or asks for a number first) — never a
      // bare number, never a guess.
      return {
        status: 'invalid',
        message: ambiguousContactMessage(
          lookup.matches.map((c) => c.name),
          ctx.language,
          ctx.variant,
        ),
      };
    }
    const contact = lookup.contact;
    const dialled = normalizePhoneForDial(contact.phone, ctx.diallingDefault);
    const shown = displayPhone(contact.phone);
    if (!isConfirmed(ctx, 'call_contact', cmd)) {
      const prompt = callConfirmationPrompt(contact.name, ctx.diallingDefault, ctx.language, ctx.variant);
      return {
        status: 'needs_confirmation',
        message: prompt,
        prompt,
        pending: { action: 'call_contact', prompt, cmd, createdAt: Date.now() },
      };
    }
    // Confirmed: hand the dial URL back. App performs the handoff;
    // this module never touches window.location.
    return {
      status: 'done_locally',
      message: callDoneMessage(contact.name, shown, ctx.language, ctx.variant),
      telUrl: toTelUrl(contact.phone, ctx.diallingDefault),
      contactName: contact.name,
      phone: dialled,
    };
  },
};
