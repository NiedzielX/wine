import { z } from 'zod';

/**
 * The guest-page theme of one restaurant (spec 2026-12-04-il-padrino-tenant, R4): colours come from closed lists, never
 * from free hex values, so every combination keeps 4.5:1 text contrast (checked in tests/restaurant-theme.test.ts).
 * Stored under `settings.theme`; set only by the operator command `restaurant:theme`.
 */
export const THEME_ACCENTS = {
  /** the Wine Match bordeaux (the guest page without a theme) */
  wine: '#5a1a2c',
  /** a darkened dusty blue: #6c9bae itself has about 3:1 against white text */
  'dusty-blue': '#3f6878'
} as const;

export const THEME_HEADERS = {
  'wine-deep': '#3b0f1c',
  graphite: '#2b2e38'
} as const;

export const THEME_HEADING_FONTS = ['default', 'serif-italic'] as const;

export type ThemeAccent = keyof typeof THEME_ACCENTS;
export type ThemeHeader = keyof typeof THEME_HEADERS;
export type ThemeHeadingFont = (typeof THEME_HEADING_FONTS)[number];

const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export const restaurantThemeSchema = z.strictObject({
  accent: z.enum(keys(THEME_ACCENTS)),
  header: z.enum(keys(THEME_HEADERS)),
  headingFont: z.enum(THEME_HEADING_FONTS),
  /** demo mode (R6): the date the menu was taken from the restaurant's website; absent = not a demo */
  demoSince: z.iso.date().optional()
});

export type RestaurantTheme = z.output<typeof restaurantThemeSchema>;
