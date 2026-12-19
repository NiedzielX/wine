import { describe, expect, it } from 'vitest';
import { buildDemoDataset } from '../src/demo/dataset';
import { createMemoryRepositories, MemoryStore } from '../src/memory/memory-repositories';
import { PublishService } from '../src/services/publishing/publish-service';
import { RestaurantService } from '../src/services/restaurants/restaurant-service';
import { contrastRatio, THEME_ON_COLOR, THEME_SOFT, themeColor, themeCssVars } from '../src/services/restaurants/theme';
import { parseWith } from '../src/validators/parse';
import { restaurantThemeSchema, THEME_ACCENTS, THEME_HEADERS, type RestaurantTheme } from '../src/validators/restaurants/theme.schema';

// spec 2026-12-04-il-padrino-tenant, R4 / AC5 / AC6
const PAPER = '#f5f3f4';
const SURFACE = '#ffffff';
const PADRINO: RestaurantTheme = { accent: 'dusty-blue', header: 'graphite', headingFont: 'serif-italic', demoSince: '2026-12-04' };

describe('theme colours keep 4.5:1 text contrast (check:design sees only guest.css, so the lists are checked here)', () => {
  const ACCENTS = Object.keys(THEME_ACCENTS) as Array<keyof typeof THEME_ACCENTS>;
  it.each(Object.entries(THEME_ACCENTS))('accent %s: light text on it, and as text on paper, surface and its soft tint', (name, hex) => {
    expect(contrastRatio(hex, THEME_ON_COLOR[name as keyof typeof THEME_ON_COLOR])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(hex, PAPER)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(hex, SURFACE)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(hex, THEME_SOFT[name as keyof typeof THEME_SOFT])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(THEME_HEADERS))('header %s: the light text of every accent on it', (_name, hex) => {
    for (const a of ACCENTS) expect(contrastRatio(hex, THEME_ON_COLOR[a])).toBeGreaterThanOrEqual(4.5);
  });

  it('the restaurant website blue itself would fail, which is why the list holds a darker one', () => {
    expect(contrastRatio('#6c9bae', '#ffffff')).toBeLessThan(4.5);
  });

  it('computes the WCAG ratio (black on white is 21:1, a colour on itself 1:1)', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#3f6878', '#3f6878')).toBe(1);
  });
});

describe('restaurantThemeSchema', () => {
  it('accepts the Il Padrino theme with and without the demo date', () => {
    expect(parseWith(restaurantThemeSchema, PADRINO)).toEqual(PADRINO);
    const { demoSince: _d, ...live } = PADRINO;
    expect(parseWith(restaurantThemeSchema, live)).toEqual(live);
  });

  it.each([
    ['an unknown field', { ...PADRINO, logo: 'x.png' }],
    ['a colour outside the list', { ...PADRINO, accent: '#6c9bae' }],
    ['an unknown header', { ...PADRINO, header: 'black' }],
    ['an unknown font', { ...PADRINO, headingFont: 'comic' }],
    ['a demo date that is not a date', { ...PADRINO, demoSince: 'yesterday' }]
  ])('refuses %s', (_label, input) => {
    expect(() => parseWith(restaurantThemeSchema, input)).toThrow(expect.objectContaining({ code: 'validation_failed' }));
  });
});

describe('themeCssVars and themeColor', () => {
  it('no theme = no properties and the Wine Match bar colour (the page renders as before)', () => {
    expect(themeCssVars(null)).toEqual({});
    expect(themeCssVars(undefined)).toEqual({});
    expect(themeColor(null)).toBe('#3b0f1c');
  });

  it('a theme overrides the four colour tokens of guest.css and the bar colour', () => {
    expect(themeCssVars(PADRINO)).toEqual({ '--color-wine': '#3f6878', '--color-wine-deep': '#2b2e38', '--color-on-wine': '#f4f6f8', '--color-wine-soft': '#edf3f6' });
    expect(themeColor(PADRINO)).toBe('#2b2e38');
  });

  it('accent wine with header wine-deep gives exactly the Wine Match tokens of guest.css', () => {
    expect(themeCssVars({ accent: 'wine', header: 'wine-deep', headingFont: 'default' })).toEqual({ '--color-wine': '#5a1a2c', '--color-wine-deep': '#3b0f1c', '--color-on-wine': '#f3e9eb', '--color-wine-soft': '#f6eef1' });
  });
});

describe('RestaurantService.guestTheme', () => {
  const setup = () => {
    const ds = buildDemoDataset({ ids: 'uuid' });
    const repos = createMemoryRepositories(MemoryStore.from(ds));
    return { ds, repos, svc: new RestaurantService(repos) };
  };

  it('a stored theme outside the lists (edited by hand) reads as no theme', async () => {
    const { ds, repos, svc } = setup();
    await repos.restaurantWriteRepository.updateSettings(ds.restaurant.id, { showUnreviewed: true, showScores: true, theme: { ...PADRINO, accent: 'pink' } as never });
    expect(await svc.guestTheme(ds.restaurant.slug)).toEqual({ theme: null });
  });

  it('null for an unknown slug, theme null for the Wine Match look', async () => {
    const { ds, svc } = setup();
    expect(await svc.guestTheme('no-such-place')).toBeNull();
    expect(await svc.guestTheme(ds.restaurant.slug)).toEqual({ theme: null });
  });

  it('gives back the stored theme, and a panel settings change keeps it', async () => {
    const { ds, repos, svc } = setup();
    await repos.restaurantWriteRepository.updateSettings(ds.restaurant.id, { showUnreviewed: true, showScores: true, theme: PADRINO });
    await new PublishService(repos as never).updateSettings(ds.restaurant.slug, { showScores: false });
    expect(await svc.guestTheme(ds.restaurant.slug)).toEqual({ theme: PADRINO });
    expect((await repos.restaurantRepository.findBySlug(ds.restaurant.slug))?.settings?.showScores).toBe(false);
  });
});

describe('RestaurantService.guestAccess (spec 2026-11-04-platform-admin-and-multi-venue, R5, R17b)', () => {
  it('an available restaurant with its theme; a paused or archived one with its name only and no theme, even when it has one', async () => {
    const ds = buildDemoDataset({ ids: 'uuid' });
    const store = MemoryStore.from(ds);
    const repos = createMemoryRepositories(store);
    const svc = new RestaurantService(repos);
    await repos.restaurantWriteRepository.updateSettings(ds.restaurant.id, { showUnreviewed: true, showScores: true, theme: PADRINO });
    expect(await svc.guestAccess(ds.restaurant.slug)).toEqual({ available: true, name: 'Halka', theme: PADRINO });
    for (const status of ['paused', 'archived'] as const) {
      store.restaurants[0].status = status;
      expect(await svc.guestAccess(ds.restaurant.slug)).toEqual({ available: false, name: 'Halka', reason: 'status' });
      expect(await svc.guestTheme(ds.restaurant.slug)).toEqual({ theme: null });
    }
    store.restaurants[0].status = 'onboarding';
    expect(await svc.guestAccess(ds.restaurant.slug)).toMatchObject({ available: true, theme: PADRINO });
    expect(await svc.guestAccess('no-such-place')).toBeNull();
  });
});
