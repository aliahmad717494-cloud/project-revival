// @ts-nocheck
/**
 * §AL Stream 1 — Section registry (21 Nov 2026).
 *
 * The dashboard's categories. Every section that App.tsx mounts lives in
 * exactly one category; the category wrappers in App.tsx follow this
 * registry's ids and order, so the hamburger menu, the dashboard home
 * grid and the mounted sections can never drift apart. Counts are the
 * real number of mounted sections per category (Tools covers tools
 * #1–100 across the S2–S6 panels).
 */

export interface DashboardCategory {
  id: string;
  /** Short label shown on the card and in the menu. */
  label: string;
  /** One plain line describing what lives here. */
  tagline: string;
  /** Text glyph for the card / menu row (no emoji images). */
  icon: string;
  /** Names of the sections mounted in this category, in mount order. */
  sections: string[];
  /** Display count; defaults to `${sections.length} sections`. */
  countLabel?: string;
}

export const DASHBOARD_CATEGORIES: readonly DashboardCategory[] = [
  {
    id: 'account',
    label: 'Account & Daily',
    tagline: 'Your account, briefing, prices, calls and bills.',
    icon: '◉',
    sections: [
      'Account', 'Profile', 'Your preferences', 'Stop', 'Morning briefing', 'Prices board',
      'Crypto prices', 'Calling', 'Shortcuts', 'Translator', 'Bills',
    ],
  },
  {
    id: 'life',
    label: 'Life & Family',
    tagline: 'Birthdays, health, money, learning and everyday life.',
    icon: '✦',
    sections: [
      'Birthdays', 'Expenses', 'Budget', 'Medicine', 'Elderly health',
      'Recipes', 'News', 'Crypto', 'Sports', 'Encyclopedia', 'Learning',
      'Business', 'Finance', 'Messages & calls', 'Automation', 'Travel',
      'Research', 'Data export', 'Kids mode', 'Reel counter', 'Battery',
    ],
  },
  {
    id: 'apps',
    label: 'Apps & Travel',
    tagline: 'Store, books, games, messages, weather and trips.',
    icon: '▣',
    sections: [
      'Store', 'Books', 'Games', 'Messages', 'WhatsApp status',
      'My agents', 'Weather', 'Flight tracker', 'Train tracker',
    ],
  },
  {
    id: 'social',
    label: 'Social & Content',
    tagline: 'Social posts, WhatsApp, dialer and daily content.',
    icon: '✎',
    sections: [
      'Social', 'WhatsApp posts', 'WhatsApp 1:1', 'Scroll', 'Dialer',
      'Daily post assistant', 'YouTube search', 'Humanize', 'Language',
    ],
  },
  {
    id: 'voice',
    label: 'Voice & Wake',
    tagline: 'Voice controls, wake-word options and new features.',
    icon: '♪',
    sections: ['Voice panel', 'Uploaded features'],
  },
  {
    id: 'tools',
    label: 'Tools',
    tagline: 'Time, fitness, calculators, converters, files and more.',
    icon: '⚙',
    sections: [
      'Time & travel tools', 'Fitness tools', 'Calculator tools',
      'Converter tools', 'QR & mobile tools', 'Smart & device tools',
      'Image & file tools', 'Daily-life tools',
    ],
    countLabel: 'Tools 1–100',
  },
  {
    id: 'settings',
    label: 'Routines & App',
    tagline: 'Routines, emergency, wake options, theme and updates.',
    icon: '✚',
    sections: [
      'Routines', 'Emergency', 'Health tips', 'Off-screen wake',
      'Lock-screen wake', 'Theme', 'Download app',
    ],
  },
];

/** Special views: the dashboard home and the unfiltered full list. */
export const DASHBOARD_HOME_ID = 'home';
export const DASHBOARD_ALL_ID = 'all';

export function categoryById(id: string): DashboardCategory | undefined {
  return DASHBOARD_CATEGORIES.find((c) => c.id === id);
}

export function categoryCountLabel(category: DashboardCategory): string {
  return category.countLabel ?? `${category.sections.length} sections`;
}
