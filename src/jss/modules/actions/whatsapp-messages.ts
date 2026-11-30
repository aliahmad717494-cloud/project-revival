// @ts-nocheck
/**
 * Action: whatsapp_messages — "Hey Ali, WhatsApp par kis ka message
 * aaya / usne kya kaha" (§AC-D, 19 Nov 2026).
 *
 * Reads ONLY what the client's own APK synced with permission
 * (server/lib/messages.js, migration v17 — digest + lookup over
 * synced_messages). Two intents:
 *   - whatsapp_message_digest — "aaj WhatsApp par kis kis ka message aaya"
 *   - whatsapp_message_lookup — "Ammi ne WhatsApp par kya kaha"
 *
 * HONEST BOUNDARY (binding): the web CANNOT read WhatsApp; there is
 * NO third-party WhatsApp message-reading API; full chat history can
 * NEVER be read — only notifications the APK saw (with permission +
 * consent) and synced. Without permission or synced data the action
 * answers honestly (status 'unavailable' with the reason) and NEVER
 * invents a message. A "not found" lookup is a successful honest
 * answer ('done_locally'), not an error.
 *
 * Async — run via `executeCommandAsync` / `processTurn`. Uses the
 * infoFetch / infoBaseUrl seam (same-origin fetch, session cookie)
 * plus the user's CSRF token when the App wired one in.
 */
import {
  fetchMessageDigest,
  fetchMessageLookup,
  formatDigestReply,
  formatLookupReply,
  resolveReplyLanguage,
  whatsappStrings,
} from '../whatsapp-message-sync';
import type { ActionDefinition, ActionOutcome } from './types';

export const WHATSAPP_MESSAGE_DIGEST_INTENT = 'whatsapp_message_digest';
export const WHATSAPP_MESSAGE_LOOKUP_INTENT = 'whatsapp_message_lookup';
export const WHATSAPP_MESSAGE_INTENTS = [
  WHATSAPP_MESSAGE_DIGEST_INTENT,
  WHATSAPP_MESSAGE_LOOKUP_INTENT,
] as const;

export const whatsappMessagesAction: ActionDefinition = {
  name: 'whatsapp_messages',
  intents: [...WHATSAPP_MESSAGE_INTENTS],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: false,
  run: async (cmd, ctx): Promise<ActionOutcome> => {
    const lang = resolveReplyLanguage(ctx.language, ctx.variant);
    const s = whatsappStrings(lang);
    const deps = { fetchFn: ctx.infoFetch, baseUrl: ctx.infoBaseUrl };

    if (cmd.kind === WHATSAPP_MESSAGE_DIGEST_INTENT) {
      const digest = await fetchMessageDigest(deps);
      if (digest === null) {
        return { status: 'unavailable', message: s.serverUnreachableDigest };
      }
      if (digest.available !== true) {
        return { status: 'unavailable', message: formatDigestReply(digest, lang) };
      }
      return { status: 'done_locally', message: formatDigestReply(digest, lang) };
    }

    if (cmd.kind === WHATSAPP_MESSAGE_LOOKUP_INTENT) {
      const name = typeof cmd.name === 'string' ? cmd.name.trim() : '';
      if (!name) {
        return { status: 'invalid', message: s.lookupMissingName };
      }
      const lookup = await fetchMessageLookup(name, deps);
      if (lookup === null) {
        return { status: 'unavailable', message: s.serverUnreachableLookup };
      }
      if (lookup.available === false) {
        return { status: 'unavailable', message: formatLookupReply(lookup, name, lang) };
      }
      return { status: 'done_locally', message: formatLookupReply(lookup, name, lang) };
    }

    return { status: 'invalid', message: 'Not a whatsapp_messages command.' };
  },
};
