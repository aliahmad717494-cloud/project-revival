// @ts-nocheck
/**
 * Action: scroll_feed / get_reel_count (backlog §Y, 19 Nov 2026).
 *
 * Voice: "scroll next" / "scroll karo" / "agli reel" / "neeche scroll
 * karo" → scroll the FOREGROUND app's feed one item forward;
 * "scroll back" / "peeche" → one item back. "Kitni reels dekh li
 * hain?" → today's approximate count, answered honestly from the
 * client-side counter.
 *
 * INTEGRATION NOTE: the parser kinds `scroll_feed` and
 * `get_reel_count` now exist in `src/modules/command-engine/parser.ts`
 * (integrated by the coordinator, 19 Nov 2026) and the action is
 * registered in `src/modules/actions/registry.ts`. The action is ASYNC
 * (native bridge call) — run it via `executeCommandAsync` /
 * `processTurn`, never the sync path.
 *
 * HONESTY: on the web build (no native plugin) the scroll is reported
 * `unavailable` — the web page cannot scroll another app, and this
 * action never pretends it did. A scroll with no scrollable feed in
 * the foreground app is also `unavailable`, not a fake success. The
 * reel count is always labelled approximate ("takreeban").
 *
 * The scroll happens ONLY on the user's explicit command (or the
 * Scroll panel's test button). No autonomous scrolling, no timers.
 * The counter is client-side localStorage only — no server DB, no
 * migration (see `src/modules/scroll/scroll-counter.ts`).
 */
import {
  dispatchScroll,
  getReelCounts,
  isScrollConsentGranted,
  type ScrollDispatchDeps,
} from '../scroll/scroll-service';
import { localStorageCounterStore } from '../scroll/scroll-counter';
import type { ScrollDirection } from '../scroll/scroll-intent';
import type { ActionDefinition, ActionOutcome } from './types';

/** Parser kinds this action handles — added to parser.ts by the coordinator. */
export const SCROLL_FEED_KINDS = ['scroll_feed', 'get_reel_count'] as const;

/** Shape of the ParsedCommand once the coordinator adds the kinds. */
export interface ScrollFeedCommand {
  kind: 'scroll_feed';
  direction: ScrollDirection;
}
export interface GetReelCountCommand {
  kind: 'get_reel_count';
}

export interface ScrollFeedActionDeps extends ScrollDispatchDeps {
  /** Test seam: "now" for the counter (tests pass a fixed date). */
  now?: Date;
}

function isRomanUrdu(ctx: { language?: string; variant?: string }): boolean {
  return ctx.language === 'ur' || ctx.variant === 'roman';
}

/** Create the action definition (factory so tests can inject a mock native port). */
export function createScrollFeedAction(deps: ScrollFeedActionDeps = {}): ActionDefinition {
  const store = deps.store ?? localStorageCounterStore();
  return {
    name: 'scroll_feed',
    intents: [...SCROLL_FEED_KINDS],
    requiresConfirmation: false,
    confirmationPrompt: () => '',
    local: true,
    run: async (cmd, ctx): Promise<ActionOutcome> => {
      const kind = cmd.kind;
      const roman = isRomanUrdu(ctx);
      const now = deps.now ?? new Date();

      if (kind === 'get_reel_count') {
        const counts = getReelCounts(store, now);
        const message = roman
          ? `Aaj aap ne takreeban ${counts.today} reels dekhi hain (is session mein ${counts.session}). Ye andaza hai — exact count nahi, kyun ke TikTok / Instagram apni UI badalte rehte hain.`
          : `You have watched about ${counts.today} reels today (${counts.session} this session). That is an approximate count, not exact — TikTok / Instagram keep changing their UI.`;
        return { status: 'done_locally', message };
      }

      if (kind !== 'scroll_feed') return { status: 'invalid', message: 'Not a scroll_feed command.' };
      const direction = cmd.direction;

      if (!isScrollConsentGranted()) {
        return {
          status: 'unavailable',
          message: roman
            ? 'Scroll ke liye pehle Scroll section mein consent dein — bina aap ki ijazat ke agent kisi app ko scroll nahi karta.'
            : 'Please give consent in the Scroll section first — the agent never scrolls another app without your permission.',
        };
      }

      const result = await dispatchScroll(direction, { ...deps, store, now });
      if (!result.scrolled) {
        return { status: 'unavailable', message: result.note ?? 'Scroll nahi ho saka.' };
      }
      const counts = result.counts;
      const message = roman
        ? direction === 'back'
          ? `Peeche scroll kar diya. Aaj takreeban ${counts.today} reels dekhi hain.`
          : `Scroll kar diya. Aaj takreeban ${counts.today} reels dekhi hain.`
        : direction === 'back'
          ? `Scrolled back. About ${counts.today} reels watched today.`
          : `Scrolled. About ${counts.today} reels watched today.`;
      return { status: 'done_locally', message };
    },
  };
}

/** Default instance — the one the coordinator registers (see the snippet). */
export const scrollFeedAction: ActionDefinition = createScrollFeedAction();
