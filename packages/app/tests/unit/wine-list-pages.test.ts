import type { GuestInteractionRepository } from '@wine-match/core';
import { createElement, type FunctionComponent } from 'react';
import { prerender } from 'react-dom/static';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RecommendationService } from '@wine-match/core';
import LandingPage from '@/app/(guest)/r/[slug]/page';
import WineDishesPage from '@/app/(guest)/r/[slug]/wine/[wineId]/dishes/page';
import WinePage from '@/app/(guest)/r/[slug]/wine/[wineId]/page';
import WineListPage from '@/app/(guest)/r/[slug]/wines/page';
import { en } from '@/i18n/en';
import { pl } from '@/i18n/pl';
import { createRequestScope } from '@/server/container';
import { explainIds, placementProblems } from './html';

/**
 * Spec 2026-11-04-guest-experience-completion, F3 (AC13, AC15, AC17): the guest's wine list and the dishes for one wine
 * (G16, both states), the link on G7 and the card on G0, rendered to HTML the way the server sends them (no script), on
 * the in-memory data source; the usage events of both states (R18).
 */

const next = () => (globalThis as unknown as { __wmNext: { headers: Map<string, string>; afterTasks: Array<Promise<unknown>> } }).__wmNext;
type Page = FunctionComponent<{ params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }>;
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SID = '3f2b8c1e-6d4a-4b7e-9c21-5a8e0f9d1b42';

async function render(page: unknown, params: Record<string, string>, search: Record<string, string> = {}, lang: 'en' | 'pl' = 'en', slug = 'halka'): Promise<string> {
  next().headers.clear();
  next().headers.set('x-wine-lang', lang);
  next().headers.set('user-agent', SAFARI);
  const { prelude } = await prerender(createElement(page as Page, { params: Promise.resolve({ slug, ...params }), searchParams: Promise.resolve(search) }));
  return (await new Response(prelude).text()).replace(/<!-- -->/g, '');
}
const settle = async () => { await Promise.all(next().afterTasks.splice(0)); };
const textOf = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&'); // `&amp;` last: no double unescaping
const attrs = (html: string, name: string) => [...html.matchAll(new RegExp(`${name}="([^"]*)"`, 'g'))].map((m) => m[1]);
const hrefs = (html: string) => attrs(html, 'href').map((h) => h.replace(/&amp;/g, '&'));

let restaurantId = '';
let repo: GuestInteractionRepository;
let savigny = '';
let duck = '';
let inactive = '';
let reds: string[] = [];
let activeCount = 0;

async function setSettings(patch: { showScores?: boolean; showUnreviewed?: boolean }) {
  const scope = await createRequestScope();
  await scope.cradle.publishService.updateSettings('halka', patch);
  await scope.dispose();
}

beforeAll(async () => {
  const scope = await createRequestScope();
  const c = scope.cradle;
  const menu = (await c.catalogService.publishedMenu('halka'))!;
  restaurantId = menu.restaurant.id;
  repo = c.guestInteractionRepository;
  duck = menu.dishes.find((d) => d.name === 'Duck breast')!.id;
  const wines = await c.wineRepository.listByRestaurant(restaurantId);
  savigny = wines.find((w) => w.name === 'Savigny-lès-Beaune')!.id;
  inactive = wines.find((w) => !w.active)!.id;
  reds = wines.filter((w) => w.active && w.profile.style === 'red').map((w) => w.id);
  activeCount = wines.filter((w) => w.active).length;
  await scope.dispose();
});
afterAll(async () => {
  await settle();
  await setSettings({ showScores: true, showUnreviewed: true });
});

describe('G16, the wine list (R7, AC15)', () => {
  it('lists every active wine with its number, glass and bottle prices, and links to G7 and to its dishes, with the session', async () => {
    const html = await render(WineListPage, {}, { sid: SID });
    const listed = attrs(html, 'data-wine');
    expect(listed).toHaveLength(activeCount);
    expect(listed).not.toContain(inactive);
    expect(textOf(html)).toContain('No. 112');
    expect(textOf(html)).toMatch(/Glass 150 ml · \d+/);
    expect(textOf(html)).toMatch(/Bottle 750 ml · \d+/);
    const links = hrefs(html);
    expect(links).toContain(`/r/halka/wine/${savigny}?sid=${SID}`);
    expect(links).toContain(`/r/halka/wine/${savigny}/dishes?sid=${SID}`);
    // every guest link carries the session
    for (const h of links.filter((x) => x.startsWith('/r/'))) expect(h, h).toContain(`sid=${SID}`);
    // the filters are closed without a filter, and are plain links
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(links).toContain(`/r/halka/wines?styles=red&sid=${SID}`);
    expect(placementProblems(html)).toEqual([]);
    expect(html).not.toMatch(/\bAI\b/);
  });

  it('filters by colour, serving and budget with the URL parameters of G3; the filters stay open while one is on', async () => {
    const red = await render(WineListPage, {}, { styles: 'red', sid: SID });
    expect(attrs(red, 'data-wine').sort()).toEqual([...reds].sort());
    expect(red).toMatch(/<details[^>]*\sopen/);
    expect(textOf(red)).toContain('Filters · 1');
    // the links of the filtered list keep the filter
    expect(hrefs(red)).toContain(`/r/halka/wine/${reds[0]}/dishes?styles=red&sid=${SID}`);
    const glass = await render(WineListPage, {}, { serving: 'glass', maxPrice: '45', sid: SID });
    const glassIds = attrs(glass, 'data-wine');
    expect(glassIds.length).toBeGreaterThan(0);
    expect(glassIds.length).toBeLessThan(activeCount);
    expect(textOf(glass)).not.toContain(en.guest.wineList.notByGlass);
  });

  it('a budget nothing fits gives the empty state with "Clear filters", not the closest wines', async () => {
    const html = await render(WineListPage, {}, { maxPrice: '1', sid: SID });
    expect(attrs(html, 'data-wine')).toEqual([]);
    expect(textOf(html)).toContain(en.guest.wineList.noneTitle);
    expect(hrefs(html)).toContain(`/r/halka/wines?sid=${SID}`);
  });

  it('in Polish: the heading, the number and the prices in Polish words', async () => {
    const html = await render(WineListPage, {}, { lang: 'pl', sid: SID }, 'pl');
    expect(textOf(html)).toContain(pl.guest.wineList.title);
    expect(textOf(html)).toContain('Nr 112');
    expect(textOf(html)).toMatch(/Kieliszek 150 ml · \d+/);
    expect(textOf(html)).toContain(pl.guest.wineList.goesWith);
  });

  it('an unknown restaurant is a 404', async () => {
    await expect(render(WineListPage, {}, {}, 'en', 'no-such-place')).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('G16, the dishes for one wine (R8, AC13, AC15)', () => {
  it('the sommelier’s pair leads with the seal, only sommelier pairs carry it, and each dish opens G7 for that dish', async () => {
    const scope = await createRequestScope();
    const expected = (await scope.cradle.recommendationService.forWine('halka', savigny, 'en'))!.result.items;
    await scope.dispose();
    const html = await render(WineDishesPage, { wineId: savigny }, { sid: SID });
    expect(attrs(html, 'data-dish')).toEqual(expected.map((i) => i.dish.id));
    expect(attrs(html, 'data-dish')[0]).toBe(duck);
    expect(attrs(html, 'data-tier')[0]).toBe('0');
    // one seal per sommelier pair, none for the engine's dishes
    expect((html.match(/data-seal="sommelier"/g) ?? []).length).toBe(expected.filter((i) => i.sommelier).length);
    expect(expected.filter((i) => i.sommelier).every((i) => i.sommelier!.status === 'approved' || i.sommelier!.status === 'modified')).toBe(true);
    expect(expected.some((i) => !i.sommelier)).toBe(true);
    // the displayed number is the raw score
    for (const i of expected) expect(html).toContain(`aria-label="Match ${i.matchScore} percent"`);
    expect(hrefs(html)).toContain(`/r/halka/wine/${savigny}?dish=${duck}&sid=${SID}`);
    expect(explainIds(html)).toEqual(['wineDishes']);
    expect(placementProblems(html)).toEqual([]);
    expect(html).not.toMatch(/\bAI\b/);
    expect(html).not.toContain('data-pick');
  });

  it('with "unreviewed" switched off only the sommelier’s pairs are listed (AC13)', async () => {
    await setSettings({ showUnreviewed: false });
    try {
      const html = await render(WineDishesPage, { wineId: savigny }, { sid: SID });
      const tiers = attrs(html, 'data-tier');
      expect(tiers.length).toBeGreaterThan(0);
      expect(tiers.every((t) => t === '0' || t === '1')).toBe(true);
      expect((html.match(/data-seal="sommelier"/g) ?? []).length).toBe(tiers.length);
    } finally {
      await setSettings({ showUnreviewed: true });
    }
  });

  it('in Polish: "Para sommeliera" and the Polish heading', async () => {
    const html = await render(WineDishesPage, { wineId: savigny }, { lang: 'pl', sid: SID }, 'pl');
    expect(textOf(html)).toContain(pl.guest.wines.sommelierPairing);
    expect(textOf(html)).toContain(pl.guest.wineDishes.heading);
    expect(textOf(html)).toContain(pl.guest.explain.wineDishes.summary);
  });

  it('an inactive wine, an unknown wine and an unknown restaurant are a 404', async () => {
    await expect(render(WineDishesPage, { wineId: inactive })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(render(WineDishesPage, { wineId: '00000000-0000-4000-8000-000000000000' })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(render(WineDishesPage, { wineId: 'not-a-uuid' })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(render(WineDishesPage, { wineId: savigny }, {}, 'en', 'no-such-place')).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('the ways in: G7 and G0 (Q13, R7)', () => {
  it('G7 of an active wine links to its dishes; an unavailable wine does not', async () => {
    const html = await render(WinePage, { wineId: savigny }, { dish: duck, sid: SID });
    expect(hrefs(html)).toContain(`/r/halka/wine/${savigny}/dishes?sid=${SID}`);
    expect(textOf(html)).toContain(en.guest.wine.goesWith);
    const gone = await render(WinePage, { wineId: inactive }, { sid: SID });
    expect(gone).not.toContain('/dishes?');
  });

  it('G0 has the wine list card under the menu', async () => {
    const html = await render(LandingPage, {}, { sid: SID });
    expect(textOf(html)).toContain(en.guest.landing.wineListTitle);
    expect(hrefs(html)).toContain(`/r/halka/wines?sid=${SID}`);
  });

  it('G0 has no wine list card when the list has no wine to show (the card only when its data exists)', async () => {
    const spy = vi.spyOn(RecommendationService.prototype, 'wineList').mockResolvedValue({ restaurant: {} as never, list: { sections: [], shown: 0, filteredOut: 0 } });
    try {
      const html = await render(LandingPage, {}, { sid: SID });
      expect(textOf(html)).not.toContain(en.guest.landing.wineListTitle);
      expect(hrefs(html)).not.toContain(`/r/halka/wines?sid=${SID}`);
      expect(textOf(html)).toContain(en.guest.landing.pickDish);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('usage events of G16 (R18)', () => {
  it('the list records the wines shown and the preferences; the dishes record the wine and the dishes shown', async () => {
    const sid = '9d1c2b3a-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
    const list = await render(WineListPage, {}, { styles: 'red', sid });
    const dishes = await render(WineDishesPage, { wineId: savigny }, { sid });
    await settle();
    const events = await repo.listBySession(restaurantId, sid);
    expect(events.map((e) => e.name)).toEqual(['wine_list_viewed', 'wine_dishes_viewed']);
    expect(events[0].props).toMatchObject({ prefs: { styles: 'red' }, wineIds: attrs(list, 'data-wine') });
    expect(events[1]).toMatchObject({ wineId: savigny, dishId: null, props: { dishIds: attrs(dishes, 'data-dish') } });
  });
});
