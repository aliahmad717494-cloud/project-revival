// @ts-nocheck — pages seed data, ported verbatim from the Main tree.
// SOURCE: server/lib/migrations/v42-next-phase-profiles.js
// (MIGRATION_V42_PAGES_SEED_SQL — 67 rows from SectionRegistry.ts
// DASHBOARD_CATEGORIES, is_system=1, status=published, visibility
// empty = all plans). The seed handler upserts by id with ON CONFLICT
// DO NOTHING. NO secrets in this file.

/** One pages row (drizzle/migrations/0001 columns). */
export interface PageSeed {
  id: string;
  slug: string;
  title: string;
  navLabel: string;
  category: string;
  sortOrder: number;
  visibilityJson: { plans: string[]; groups: string[] };
  isSystem: boolean;
  status: "published" | "draft" | "archived";
}

export const PAGES_DATA: PageSeed[] = [
  { id: "account", slug: "account", title: "Account", navLabel: "Account", category: "account", sortOrder: 0, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "profile", slug: "profile", title: "Profile", navLabel: "Profile", category: "account", sortOrder: 1, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "your-preferences", slug: "your-preferences", title: "Your preferences", navLabel: "Your preferences", category: "account", sortOrder: 2, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "stop", slug: "stop", title: "Stop", navLabel: "Stop", category: "account", sortOrder: 3, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "morning-briefing", slug: "morning-briefing", title: "Morning briefing", navLabel: "Morning briefing", category: "account", sortOrder: 4, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "prices-board", slug: "prices-board", title: "Prices board", navLabel: "Prices board", category: "account", sortOrder: 5, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "crypto-prices", slug: "crypto-prices", title: "Crypto prices", navLabel: "Crypto prices", category: "account", sortOrder: 6, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "calling", slug: "calling", title: "Calling", navLabel: "Calling", category: "account", sortOrder: 7, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "shortcuts", slug: "shortcuts", title: "Shortcuts", navLabel: "Shortcuts", category: "account", sortOrder: 8, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "translator", slug: "translator", title: "Translator", navLabel: "Translator", category: "account", sortOrder: 9, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "bills", slug: "bills", title: "Bills", navLabel: "Bills", category: "account", sortOrder: 10, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "birthdays", slug: "birthdays", title: "Birthdays", navLabel: "Birthdays", category: "life", sortOrder: 0, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "expenses", slug: "expenses", title: "Expenses", navLabel: "Expenses", category: "life", sortOrder: 1, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "budget", slug: "budget", title: "Budget", navLabel: "Budget", category: "life", sortOrder: 2, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "medicine", slug: "medicine", title: "Medicine", navLabel: "Medicine", category: "life", sortOrder: 3, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "elderly-health", slug: "elderly-health", title: "Elderly health", navLabel: "Elderly health", category: "life", sortOrder: 4, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "recipes", slug: "recipes", title: "Recipes", navLabel: "Recipes", category: "life", sortOrder: 5, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "news", slug: "news", title: "News", navLabel: "News", category: "life", sortOrder: 6, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "crypto", slug: "crypto", title: "Crypto", navLabel: "Crypto", category: "life", sortOrder: 7, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "sports", slug: "sports", title: "Sports", navLabel: "Sports", category: "life", sortOrder: 8, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "encyclopedia", slug: "encyclopedia", title: "Encyclopedia", navLabel: "Encyclopedia", category: "life", sortOrder: 9, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "learning", slug: "learning", title: "Learning", navLabel: "Learning", category: "life", sortOrder: 10, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "business", slug: "business", title: "Business", navLabel: "Business", category: "life", sortOrder: 11, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "finance", slug: "finance", title: "Finance", navLabel: "Finance", category: "life", sortOrder: 12, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "messages-and-calls", slug: "messages-and-calls", title: "Messages & calls", navLabel: "Messages & calls", category: "life", sortOrder: 13, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "automation", slug: "automation", title: "Automation", navLabel: "Automation", category: "life", sortOrder: 14, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "travel", slug: "travel", title: "Travel", navLabel: "Travel", category: "life", sortOrder: 15, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "research", slug: "research", title: "Research", navLabel: "Research", category: "life", sortOrder: 16, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "data-export", slug: "data-export", title: "Data export", navLabel: "Data export", category: "life", sortOrder: 17, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "kids-mode", slug: "kids-mode", title: "Kids mode", navLabel: "Kids mode", category: "life", sortOrder: 18, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "reel-counter", slug: "reel-counter", title: "Reel counter", navLabel: "Reel counter", category: "life", sortOrder: 19, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "battery", slug: "battery", title: "Battery", navLabel: "Battery", category: "life", sortOrder: 20, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "store", slug: "store", title: "Store", navLabel: "Store", category: "apps", sortOrder: 0, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "books", slug: "books", title: "Books", navLabel: "Books", category: "apps", sortOrder: 1, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "games", slug: "games", title: "Games", navLabel: "Games", category: "apps", sortOrder: 2, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "messages", slug: "messages", title: "Messages", navLabel: "Messages", category: "apps", sortOrder: 3, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "whatsapp-status", slug: "whatsapp-status", title: "WhatsApp status", navLabel: "WhatsApp status", category: "apps", sortOrder: 4, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "my-agents", slug: "my-agents", title: "My agents", navLabel: "My agents", category: "apps", sortOrder: 5, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "weather", slug: "weather", title: "Weather", navLabel: "Weather", category: "apps", sortOrder: 6, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "flight-tracker", slug: "flight-tracker", title: "Flight tracker", navLabel: "Flight tracker", category: "apps", sortOrder: 7, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "train-tracker", slug: "train-tracker", title: "Train tracker", navLabel: "Train tracker", category: "apps", sortOrder: 8, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "social", slug: "social", title: "Social", navLabel: "Social", category: "social", sortOrder: 0, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "whatsapp-posts", slug: "whatsapp-posts", title: "WhatsApp posts", navLabel: "WhatsApp posts", category: "social", sortOrder: 1, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "whatsapp-1-1", slug: "whatsapp-1-1", title: "WhatsApp 1:1", navLabel: "WhatsApp 1:1", category: "social", sortOrder: 2, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "scroll", slug: "scroll", title: "Scroll", navLabel: "Scroll", category: "social", sortOrder: 3, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "dialer", slug: "dialer", title: "Dialer", navLabel: "Dialer", category: "social", sortOrder: 4, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "daily-post-assistant", slug: "daily-post-assistant", title: "Daily post assistant", navLabel: "Daily post assistant", category: "social", sortOrder: 5, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "youtube-search", slug: "youtube-search", title: "YouTube search", navLabel: "YouTube search", category: "social", sortOrder: 6, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "humanize", slug: "humanize", title: "Humanize", navLabel: "Humanize", category: "social", sortOrder: 7, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "language", slug: "language", title: "Language", navLabel: "Language", category: "social", sortOrder: 8, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "voice-panel", slug: "voice-panel", title: "Voice panel", navLabel: "Voice panel", category: "voice", sortOrder: 0, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "uploaded-features", slug: "uploaded-features", title: "Uploaded features", navLabel: "Uploaded features", category: "voice", sortOrder: 1, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "time-and-travel-tools", slug: "time-and-travel-tools", title: "Time & travel tools", navLabel: "Time & travel tools", category: "tools", sortOrder: 0, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "fitness-tools", slug: "fitness-tools", title: "Fitness tools", navLabel: "Fitness tools", category: "tools", sortOrder: 1, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "calculator-tools", slug: "calculator-tools", title: "Calculator tools", navLabel: "Calculator tools", category: "tools", sortOrder: 2, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "converter-tools", slug: "converter-tools", title: "Converter tools", navLabel: "Converter tools", category: "tools", sortOrder: 3, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "qr-and-mobile-tools", slug: "qr-and-mobile-tools", title: "QR & mobile tools", navLabel: "QR & mobile tools", category: "tools", sortOrder: 4, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "smart-and-device-tools", slug: "smart-and-device-tools", title: "Smart & device tools", navLabel: "Smart & device tools", category: "tools", sortOrder: 5, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "image-and-file-tools", slug: "image-and-file-tools", title: "Image & file tools", navLabel: "Image & file tools", category: "tools", sortOrder: 6, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "daily-life-tools", slug: "daily-life-tools", title: "Daily-life tools", navLabel: "Daily-life tools", category: "tools", sortOrder: 7, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "routines", slug: "routines", title: "Routines", navLabel: "Routines", category: "settings", sortOrder: 0, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "emergency", slug: "emergency", title: "Emergency", navLabel: "Emergency", category: "settings", sortOrder: 1, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "health-tips", slug: "health-tips", title: "Health tips", navLabel: "Health tips", category: "settings", sortOrder: 2, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "off-screen-wake", slug: "off-screen-wake", title: "Off-screen wake", navLabel: "Off-screen wake", category: "settings", sortOrder: 3, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "lock-screen-wake", slug: "lock-screen-wake", title: "Lock-screen wake", navLabel: "Lock-screen wake", category: "settings", sortOrder: 4, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "theme", slug: "theme", title: "Theme", navLabel: "Theme", category: "settings", sortOrder: 5, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
  { id: "download-app", slug: "download-app", title: "Download app", navLabel: "Download app", category: "settings", sortOrder: 6, visibilityJson: { plans: [], groups: [] }, isSystem: true, status: "published" },
];

export const PAGES_COUNT = PAGES_DATA.length;

/** Target row count in the pages table after seeding. */
export const PAGES_TARGET_TOTAL = 67;
