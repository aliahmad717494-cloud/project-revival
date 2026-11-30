// @ts-nocheck
/**
 * Local-first answer layers (Stream 3, 16 Nov 2026) — shared frontend
 * labels for the layer that ACTUALLY produced an answer.
 *
 * CANONICAL COPY (Phase 6 Shared Consistency, 22 Nov 2026): this file
 * in the MAIN project is the one source of truth for the answer-layer
 * labels, including the 'prediction' layer (18 Nov 2026 prediction
 * disclaimer round). The Lovable package carries a byte-identical copy
 * kept in step by `scripts/sync-shared.mjs` (`npm run sync:shared`).
 *
 *   local-action — the client-side parser answered (time/date/tasks/
 *     reminders/weather/prayer/fuel/calls, …). Never reaches the server.
 *   kb           — the server's knowledge base answered (no provider call).
 *   local-model  — the on-device Ollama model answered.
 *   api          — an API provider answered (keyed or keyless lane).
 *   prediction   — the server answered a future-price/value question
 *     with the prediction disclaimer (estimate only, or an honest
 *     "cannot predict" — never a future price stated as fact).
 *     Added 18 Nov 2026 (prediction disclaimer round).
 *   custom-command — an admin-defined custom voice command answered
 *     with its canned reply (Admin Feature Manager, migration v26).
 *     Added 19 Nov 2026 (§AC-B).
 *
 * The label names the LAYER, never the provider or model — AiChatPanel's
 * rule that the provider/model is never shown to the user still holds.
 */

export type AnswerLayer = 'local-action' | 'kb' | 'local-model' | 'api' | 'prediction' | 'custom-command';

export const ANSWER_LAYERS: readonly AnswerLayer[] = ['local-action', 'kb', 'local-model', 'api', 'prediction', 'custom-command'];

/** Human-readable layer labels for the UI (never a provider/model name). */
export const ANSWER_LAYER_LABELS: Record<AnswerLayer, string> = {
  'local-action': 'Answered locally — on-device command',
  kb: 'Answered from your knowledge base',
  'local-model': 'Answered by the on-device model (Ollama)',
  api: 'Answered via the AI provider',
  prediction: 'Prediction — estimate only, with a disclaimer',
  'custom-command': 'Answered by an admin-defined custom command',
};

/** True when the value is one of the six layer labels. */
export function isAnswerLayer(value: unknown): value is AnswerLayer {
  return typeof value === 'string' && (ANSWER_LAYERS as readonly string[]).includes(value);
}
