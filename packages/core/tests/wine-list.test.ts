import { describe, expect, it } from 'vitest';
import { buildDemoDataset } from '../src/demo/dataset';
import { DEFAULT_PREFS, type Restaurant } from '../src/domain/types';
import { passesHardFilters } from '../src/engine/recommend';
import { recommendDishesForWine } from '../src/engine/reverse';
import { WINE_STYLES } from '../src/guest/prefs';
import { wineListForGuest } from '../src/guest/wine-list';
import { createMemoryRepositories, MemoryStore } from '../src/memory/memory-repositories';
import { RecommendationService } from '../src/services/guest/recommendation-service';
import { PicksService } from '../src/services/picks/picks-service';
import { PublishService } from '../src/services/publishing/publish-service';

const ACTOR = { id: '00000000-0000-4000-8000-0000000000aa', name: 'Tomasz Nowak' };

/**
 * Spec 2026-11-04-guest-experience-completion, F3 (AC12, AC15): the guest's wine list (G16, "list" state) and the
 * dishes for one wine through the guest service, on the published view of the demo restaurant.
 */
const ds = buildDemoDataset({ ids: 'uuid' });
const wine = (name: string) => ds.wines.find((w) => w.name === name)!;

/** A store with the demo restaurant and a second restaurant that has one wine of its own. */
function storeWithNeighbour() {
  const store = MemoryStore.from(ds);
  const other: Restaurant = { ...ds.restaurant, id: '00000000-0000-4000-8000-00000000beef', slug: 'other', name: 'Other' };
  store.restaurants.push(other);
  const foreign = { ...ds.wines[0], id: '00000000-0000-4000-8000-00000000f00d', name: 'Foreign wine' };
  store.wines.set(other.id, [foreign]);
  store.dishes.set(other.id, []);
  store.pairings.set(other.id, []);
  return { store, foreign };
}
const svc = (store = MemoryStore.from(ds)) => new RecommendationService(createMemoryRepositories(store));

describe('wineListForGuest', () => {
  it('lists the active wines by style (sparkling to sweet), each style by list number', () => {
    const list = wineListForGuest(ds.wines, DEFAULT_PREFS);
    const active = ds.wines.filter((w) => w.active);
    expect(list.shown).toBe(active.length);
    expect(list.filteredOut).toBe(0);
    expect(list.sections.flatMap((s) => s.wines).map((w) => w.id).sort()).toEqual(active.map((w) => w.id).sort());
    const order = list.sections.map((s) => WINE_STYLES.indexOf(s.style));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const s of list.sections) {
      expect(s.wines.every((w) => w.profile.style === s.style)).toBe(true);
      const numbers = s.wines.map((w) => w.listNumber!);
      expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    }
    // an inactive wine is never on the list
    expect(list.sections.flatMap((s) => s.wines).some((w) => w.name === 'Hochar Père et Fils')).toBe(false);
  });

  it('filters by style, serving and budget with the same rule as the dish list (passesHardFilters)', () => {
    for (const prefs of [
      { ...DEFAULT_PREFS, styles: ['red' as const] },
      { ...DEFAULT_PREFS, serving: 'glass' as const },
      { ...DEFAULT_PREFS, serving: 'glass' as const, maxPrice: 45 },
      { ...DEFAULT_PREFS, maxPrice: 200 }
    ]) {
      const list = wineListForGuest(ds.wines, prefs);
      const expected = ds.wines.filter((w) => passesHardFilters(w, prefs)).map((w) => w.id).sort();
      expect(list.sections.flatMap((s) => s.wines).map((w) => w.id).sort()).toEqual(expected);
      expect(list.shown + list.filteredOut).toBe(ds.wines.filter((w) => w.active).length);
    }
  });

  it('gives an empty list (no relaxation) when nothing fits the budget, and counts what was left out', () => {
    const list = wineListForGuest(ds.wines, { ...DEFAULT_PREFS, maxPrice: 1 });
    expect(list.sections).toEqual([]);
    expect(list.shown).toBe(0);
    expect(list.filteredOut).toBe(ds.wines.filter((w) => w.active).length);
  });

  it('puts wines without a list number after the numbered ones, then by name', () => {
    const reds = ds.wines.filter((w) => w.active && w.profile.style === 'red').slice(0, 3);
    const [a, b, c] = reds;
    const wines = [{ ...a, listNumber: undefined, name: 'Zeta' }, { ...b, listNumber: undefined, name: 'Alpha' }, { ...c, listNumber: 5 }];
    expect(wineListForGuest(wines, DEFAULT_PREFS).sections[0].wines.map((w) => w.name)).toEqual([c.name, 'Alpha', 'Zeta']);
  });
});

describe('RecommendationService.wineList', () => {
  it('returns the list of the published view, in the guest’s language', async () => {
    const out = (await svc().wineList('halka', { styles: ['white'] }, 'pl'))!;
    expect(out.restaurant.slug).toBe('halka');
    expect(out.list.sections.map((s) => s.style)).toEqual(['white']);
    expect(await svc().wineList('nope')).toBeNull();
  });
});

describe('RecommendationService.forWine', () => {
  const decided = ds.pairings.filter((p) => p.status !== 'suggested');
  const published = ds.dishes.filter((d) => d.status === 'published');

  it('returns exactly what recommendDishesForWine returns on the published data', async () => {
    const w = wine('Savigny-lès-Beaune');
    const out = (await svc().forWine('halka', w.id))!;
    const direct = recommendDishesForWine(w, published, decided);
    expect(out.result.items.map((i) => [i.dish.id, i.matchScore, i.tier])).toEqual(direct.items.map((i) => [i.dish.id, i.matchScore, i.tier]));
    expect(out.wine.id).toBe(w.id);
    // the demo has the Savigny as the duck's primary pair: it leads with the seal
    expect(out.result.items[0]).toMatchObject({ tier: 0, sommelier: { role: 'primary' } });
    expect(out.result.items[0].dish.name).toBe('Duck breast');
  });

  it('never lists an unpublished dish', async () => {
    const draft = ds.dishes.find((d) => d.status === 'draft')!;
    for (const w of ds.wines.filter((x) => x.active)) {
      const out = (await svc().forWine('halka', w.id))!;
      expect(out.result.items.some((i) => i.dish.id === draft.id)).toBe(false);
    }
  });

  it('is null for an unknown restaurant, an inactive wine, an unknown wine and another restaurant’s wine', async () => {
    const { store, foreign } = storeWithNeighbour();
    const s = svc(store);
    expect(await s.forWine('nope', wine('Morgon').id)).toBeNull();
    expect(await s.forWine('halka', wine('Hochar Père et Fils').id)).toBeNull();
    expect(await s.forWine('halka', '00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(await s.forWine('halka', foreign.id)).toBeNull();
    // the same wine is known in its own restaurant
    expect(await s.forWine('other', foreign.id)).not.toBeNull();
  });

  it('with "unreviewed" switched off lists only the sommelier’s pairs (AC13)', async () => {
    const store = MemoryStore.from(ds);
    store.restaurants[0].settings = { ...store.restaurants[0].settings!, showUnreviewed: false };
    for (const w of ds.wines.filter((x) => x.active)) {
      const out = (await svc(store).forWine('halka', w.id))!;
      expect(out.result.items.every((i) => i.tier < 2 && i.sommelier !== null), w.name).toBe(true);
    }
  });

  it('is not changed by the restaurant’s published picks: the wine is fixed, so there is nothing to order', async () => {
    const store = MemoryStore.from(ds);
    const repos = createMemoryRepositories(store);
    let seq = 0;
    const deps = { ...repos, clock: { now: () => new Date('2026-12-19T10:00:00.000Z') }, idGenerator: { uuid: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}` } };
    const publish = new PublishService(deps);
    const guest = new RecommendationService(repos);
    await publish.publish('halka', ACTOR);
    const actives = ds.wines.filter((w) => w.active);
    const before = await Promise.all(actives.map(async (w) => (await guest.forWine('halka', w.id))!.result));
    const picks = new PicksService(deps);
    for (const w of actives.slice(0, 5)) await picks.set('halka', w.id, true, ACTOR);
    await publish.publish('halka', ACTOR);
    // the picks did reach guests (a dish list carries the mark somewhere) …
    const marked = await Promise.all(ds.dishes.filter((d) => d.status === 'published').map(async (d) => (await guest.forDish('halka', d.id))!.result.items.some((i) => i.restaurantPick)));
    expect(marked.some(Boolean)).toBe(true);
    // … and the dishes for every wine are what they were
    const after = await Promise.all(actives.map(async (w) => (await guest.forWine('halka', w.id))!.result));
    expect(after).toEqual(before);
  });
});
