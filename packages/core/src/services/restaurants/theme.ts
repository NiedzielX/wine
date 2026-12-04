import { THEME_ACCENTS, THEME_HEADERS, type RestaurantTheme } from '../../validators/restaurants/theme.schema';

/** Text on a themed accent and header, per accent: `wine` keeps the Wine Match colour, so `accent: wine` looks like no theme. */
export const THEME_ON_COLOR = { wine: '#f3e9eb', 'dusty-blue': '#f4f6f8' } as const satisfies Record<keyof typeof THEME_ACCENTS, string>;
/** The light tint behind accent text (chips, soft cards) on a themed page. */
export const THEME_SOFT = { wine: '#f6eef1', 'dusty-blue': '#edf3f6' } as const satisfies Record<keyof typeof THEME_ACCENTS, string>;

/** WCAG 2.x contrast ratio of two `#rrggbb` colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The guest-theme CSS custom properties for one restaurant (spec 2026-12-04-il-padrino-tenant, R4). They override the
 * tokens of `guest.css` on the restaurant's container only; no theme = no properties, so the page renders as before.
 */
export function themeCssVars(theme: RestaurantTheme | null | undefined): Record<string, string> {
  if (!theme) return {};
  return {
    '--color-wine': THEME_ACCENTS[theme.accent],
    '--color-wine-deep': THEME_HEADERS[theme.header],
    '--color-on-wine': THEME_ON_COLOR[theme.accent],
    '--color-wine-soft': THEME_SOFT[theme.accent]
  };
}

/** The browser bar colour (`viewport.themeColor`): the header of the theme, or the Wine Match default. */
export function themeColor(theme: RestaurantTheme | null | undefined): string {
  return theme ? THEME_HEADERS[theme.header] : THEME_HEADERS['wine-deep'];
}
