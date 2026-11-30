// @ts-nocheck
/**
 * Tools §AG Stream 5 — voice action: tool_video_trimmer (#80).
 *
 * Voice cannot supply a file, so this action honestly directs the user
 * to the Tools panel where the real work happens on-device. It never
 * claims to have done the work. The coordinator wires the `tool_*`
 * kind into parser.ts and this definition into registry.ts via
 * TOOLS_S5_ACTIONS (tools-s5-registry.ts).
 */
import { toolsS5Reply } from './tools-s5-strings';
import type { ActionDefinition, ActionOutcome } from './types';

export const videoTrimmerToolAction: ActionDefinition = {
  name: 'tool_video_trimmer',
  intents: ['tool_video_trimmer' as never],
  requiresConfirmation: false,
  confirmationPrompt: () => '',
  local: true,
  run: (cmd, ctx): ActionOutcome => {
    if ((cmd as { kind: string }).kind !== 'tool_video_trimmer') return { status: 'invalid', message: 'Not a tool_video_trimmer command.' };
    const lang = ctx.variant === 'roman' ? 'roman' : ctx.language === 'ur' ? 'ur' : 'en';
    return { status: 'done_locally', message: toolsS5Reply('tool_video_trimmer', lang) };
  },
};
