// @ts-nocheck
/** Action: add_contact — save a user-entered contact, but ONLY after
 *  the number has been READ BACK for confirmation. The phone is
 *  captured as spoken digits (digits only — number words are a
 *  documented parser limitation) and the contact is saved only on an
 *  explicit yes. Never seeded, never imported, never synced. */
import { displayPhone, isCallablePhone } from '../contacts/contacts';
import {
  addContactReadBackPrompt,
  contactSavedMessage,
  duplicateContactMessage,
  invalidPhoneMessage,
} from './prompts';
import { isConfirmed, type ActionDefinition, type ActionOutcome } from './types';

export const addContactAction: ActionDefinition = {
  name: 'add_contact',
  intents: ['add_contact'],
  requiresConfirmation: true,
  confirmationPrompt: (cmd, language = 'en', variant = 'script') => {
    if (cmd.kind !== 'add_contact') return '';
    return addContactReadBackPrompt(cmd.name, displayPhone(cmd.phone), language, variant);
  },
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if (cmd.kind !== 'add_contact') return { status: 'invalid', message: 'Not an add_contact command.' };
    const shown = displayPhone(cmd.phone);
    if (!isCallablePhone(cmd.phone)) {
      return { status: 'invalid', message: invalidPhoneMessage(cmd.phone, ctx.language, ctx.variant) };
    }
    if (ctx.contacts.list().some((c) => c.name.toLowerCase() === cmd.name.trim().toLowerCase())) {
      return { status: 'invalid', message: duplicateContactMessage(cmd.name, ctx.language, ctx.variant) };
    }
    if (!isConfirmed(ctx, 'add_contact', cmd)) {
      const prompt = addContactReadBackPrompt(cmd.name, shown, ctx.language, ctx.variant);
      return {
        status: 'needs_confirmation',
        message: prompt,
        prompt,
        pending: { action: 'add_contact', prompt, cmd, createdAt: Date.now() },
      };
    }
    const saved = ctx.contacts.add(cmd.name, cmd.phone);
    if (!saved.ok) return { status: 'invalid', message: saved.reason };
    return {
      status: 'done_locally',
      message: contactSavedMessage(saved.contact.name, displayPhone(saved.contact.phone), ctx.language, ctx.variant),
      contactName: saved.contact.name,
      phone: saved.contact.phone,
    };
  },
};
