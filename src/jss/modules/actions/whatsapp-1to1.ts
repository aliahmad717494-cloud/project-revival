// @ts-nocheck
/** Action: whatsapp_1to1 — semi-auto 1:1 WhatsApp handoffs (migration
 *  v25, backlog §W — Ali approved: the agent opens the WhatsApp chat
 *  and the USER sends the message / voice note; the agent never sends).
 *
 *  Voice command: "Hey Ali, WhatsApp par <name/number> ko voice
 *  message kar do" → POST /api/v1/social/whatsapp-1to1/handoff
 *  (kind 'voice') → the returned wa.me chat URL is the handoff; App
 *  navigates to it and the user records the voice note. Text:
 *  "... ko message karo <text>" → kind 'text' → wa.me?text= prefilled.
 *  Calls are NOT handled here — turn.ts's channel flow already opens
 *  the dialer / WhatsApp chat for calls (with confirmation).
 *
 *  Target resolution: a raw number goes straight through; a name is
 *  looked up in the on-device contacts first (same disambiguation
 *  rule as call_contact — two matches ⇒ "which one?", never a
 *  guess); when the name is not on-device, the server tries its saved
 *  contacts (mobile_contacts). The server enforces the daily counter
 *  (default 10/day per kind) — a 429 is reported honestly, never
 *  faked into a link.
 *
 *  Async — run via `executeCommandAsync` / `processTurn`. Uses the
 *  infoFetch / infoBaseUrl seam (same-origin fetch, session cookie)
 *  plus the user's CSRF token when the App wired one in. */
import { ambiguousContactMessage, contactNotFoundMessage } from './prompts';
import { getApiBaseUrl } from '../config';
import type { ActionDefinition, ActionOutcome } from './types';

export const whatsapp1to1Action: ActionDefinition = {
  name: 'whatsapp_1to1',
  intents: ['whatsapp_1to1'],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    if (cmd.kind !== 'whatsapp_1to1') return { status: 'invalid', message: 'Not a whatsapp_1to1 command.' };
    if (cmd.waKind === 'text' && !cmd.text) {
      return {
        status: 'invalid',
        message: 'Message kya likhna hai? Dobara kahen — jaisay "WhatsApp par Ammi ko message karo ke aaj Zain busy hai".',
      };
    }
    // Resolve the target: a raw number goes straight through; a name
    // is looked up on-device first (disambiguation, never guessing);
    // not-found on-device → the server tries its saved contacts.
    let phone = cmd.phone ?? null;
    let contactName = cmd.name ?? null;
    if (!phone && cmd.name) {
      const lookup = ctx.contacts.lookup(cmd.name);
      if (lookup.kind === 'ambiguous') {
        return {
          status: 'invalid',
          message: ambiguousContactMessage(lookup.matches.map((c) => c.name), ctx.language, ctx.variant),
        };
      }
      if (lookup.kind === 'found') {
        phone = lookup.contact.phone;
        contactName = lookup.contact.name;
      }
    }
    const fetchFn = ctx.infoFetch ?? (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) {
      return { status: 'unavailable', message: 'Server se rabta nahi ho raha — WhatsApp chat nahi khol saka.' };
    }
    const baseUrl = ctx.infoBaseUrl ?? getApiBaseUrl();
    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}/social/whatsapp-1to1/handoff`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(ctx.csrfToken ? { 'X-CSRF-Token': ctx.csrfToken } : {}),
        },
        body: JSON.stringify({
          kind: cmd.waKind,
          phone: phone ?? undefined,
          contactName: contactName ?? undefined,
          text: cmd.text ?? undefined,
        }),
      });
    } catch {
      return { status: 'unavailable', message: 'Server se rabta nahi ho raha — WhatsApp chat nahi khol saka. Server chal raha hai?' };
    }
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (res.status === 401) {
      return { status: 'unavailable', message: 'Sign in karain — WhatsApp chat kholne ke liye sign in zaroori hai.' };
    }
    if (res.status === 404) {
      return {
        status: 'invalid',
        message: body?.error?.message ?? contactNotFoundMessage(cmd.name ?? '', ctx.language, ctx.variant),
      };
    }
    if (res.status === 409) {
      const matches = Array.isArray(body?.error?.matches) ? body.error.matches.map((m: any) => m.name) : [];
      return {
        status: 'invalid',
        message: matches.length > 0
          ? ambiguousContactMessage(matches, ctx.language, ctx.variant)
          : (body?.error?.message ?? 'Kaun sa contact?'),
      };
    }
    if (res.status === 429) {
      return { status: 'unavailable', message: body?.error?.message ?? 'Aaj ki limit khatam ho gayi hai — kal phir koshish karein.' };
    }
    if (!res.ok || !body?.handoff) {
      return { status: 'unavailable', message: body?.error?.message ?? 'WhatsApp chat nahi khol saka — dobara koshish karain.' };
    }
    const h = body.handoff;
    const url = h.chatUrl ?? h.telUrl ?? null;
    if (!url) {
      return { status: 'unavailable', message: 'WhatsApp chat ka link nahi ban saka.' };
    }
    let message = h.instruction ?? '';
    if (cmd.waKind === 'voice' && cmd.text) message += ` (Kehna hai: "${cmd.text}")`;
    return {
      status: 'done_locally',
      message,
      handoffUrl: url,
      telUrl: h.telUrl ?? undefined,
      channel: h.channel ?? 'whatsapp',
      contactName: h.contactName ?? contactName ?? undefined,
      phone: h.phone,
    };
  },
};
