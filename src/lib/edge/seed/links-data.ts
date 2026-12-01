// @ts-nocheck — feature-to-plan links + briefing admin features seed data.
// NO secrets in this file.
//
// FEATURE_PLAN_LINKS — deliberately EMPTY, by design, matching Main:
// Main server/lib/admin-control-center.js (§C1) states `feature_plans`
// is "the explicit mapping table seeded EMPTY on purpose; empty = all
// plans (D1 default)", and the v42 migration creates the table with no
// seed rows. An empty mapping never restricts a feature: a feature is
// visible on a plan unless BOTH the plans allow-list AND feature_plans
// restrict it. The admin adds explicit mappings later from the Feature
// Management Center. The seed handler still reports the "links" target
// (total 0, done immediately) so the protocol stays uniform.
//
// BRIEFING_ADMIN_FEATURES — the 5 built-in briefing features from the
// repo's briefing function (src/lib/edge/briefing/index.ts,
// BRIEFING_FEATURES). They are client-togglable by default; the admin
// rows seed them as enabled + locked (the admin default in the briefing
// function: locked = true), added_by "seed". A re-run upserts them
// idempotently and never overwrites an admin's later change to
// `enabled` (ON CONFLICT DO NOTHING).

/** One briefing_admin_features row (drizzle/migrations/0001 columns). */
export interface BriefingAdminFeatureSeed {
  feature: string;
  enabled: boolean;
  locked: boolean;
  addedBy: string | null;
}

export interface FeaturePlanLink {
  featureKey: string;
  planId: "free" | "basic" | "standard" | "premium";
}

/** Explicit plan -> feature mappings. Empty by design (see above). */
export const FEATURE_PLAN_LINKS: FeaturePlanLink[] = [];

export const FEATURE_PLAN_LINKS_COUNT = FEATURE_PLAN_LINKS.length;

/** Target row count in feature_plans after seeding (empty by design). */
export const FEATURE_PLAN_LINKS_TARGET_TOTAL = 0;

export const BRIEFING_ADMIN_FEATURES: BriefingAdminFeatureSeed[] = [
  { feature: "weather", enabled: true, locked: true, addedBy: "seed" },
  { feature: "dollar", enabled: true, locked: true, addedBy: "seed" },
  { feature: "petrol", enabled: true, locked: true, addedBy: "seed" },
  { feature: "prayer", enabled: true, locked: true, addedBy: "seed" },
  { feature: "news", enabled: true, locked: true, addedBy: "seed" },
];

export const BRIEFING_ADMIN_FEATURES_COUNT = BRIEFING_ADMIN_FEATURES.length;

/** Target row count in briefing_admin_features after seeding. */
export const BRIEFING_ADMIN_FEATURES_TARGET_TOTAL = 5;
