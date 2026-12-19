import { AgentBrowser, queryDatabase } from '@wine-match/testkit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from './boundaries';
import { NEW_RESTAURANT } from './new-restaurant';
import { e2eSuite } from './support';

/**
 * Spec 2026-11-04-guest-experience-completion, F3 (AC13, AC15, AC17): the guest's wine list and the dishes for one wine
 * (G16, both states) on the built app over PostgreSQL, WITHOUT JavaScript — every script request of the session is
 * aborted before the first page (lesson e2e-without-javascript), so the filters, the details and every link work as
 * plain HTML. Read-only: the file changes no data. It starts from the published demo state and picks its wine from what
 * the pages render (lesson 2026-11-27-e2e-files-share-one-database): the first wine whose dishes page has a seal.
 */
describe('G16: the wine list and the dishes for a wine, without JavaScript', () => {
  const { browser, baseUrl } = e2eSuite('wine-list');
  const SID = '6e1f0c2d-3b4a-4c5d-8e6f-7a8b9c0d1e2f';

  beforeAll(async () => {
    await AgentBrowser.verifyVersion();
    await browser.open('about:blank');
    await browser.run('network', 'route', '**/*.js', '--abort');
  });
  afterAll(async () => {
    await browser.close();
  });

  const attr = async (selector: string, name: string) => JSON.parse((await browser.run('eval', `document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(name)}) ?? null`)).trim()) as string | null;

  it('G0 → wine list → dishes for a wine → G7 for that dish, in one session, with the sommelier’s pair first', async () => {
    await browser.open(`${baseUrl()}/r/halka?sid=${SID}`);
    await browser.waitForPageText('Starting with the wine?');
    expect((await browser.run('eval', 'typeof window.next === "object" && !!window.next?.router')).trim()).toBe('false');
    expect(await attr('a[href^="/r/halka/wines"]', 'href')).toBe(`/r/halka/wines?sid=${SID}`);
    await browser.click('a[href^="/r/halka/wines"]');
    await browser.waitForUrl('/r/halka/wines');
    expect(await browser.text('h1')).toBe('Wine list');
    const listed = await browser.count('li[data-wine]');
    expect(listed).toBeGreaterThan(5);
    expect(await browser.count('details[open]')).toBe(0);
    await browser.waitForPageText('What does it go with?');

    // the first wine whose dishes page has a sommelier's pair (the demo has several)
    const ids = JSON.parse((await browser.run('eval', '[...document.querySelectorAll("li[data-wine]")].map((li) => li.getAttribute("data-wine"))')).trim()) as string[];
    let wine = '';
    for (const id of ids) {
      const html = await (await fetch(`${baseUrl()}/r/halka/wine/${id}/dishes?sid=${SID}`, { headers: { 'x-wine-match-synthetic': '1' } })).text();
      if (html.includes('data-seal="sommelier"')) { wine = id; break; }
    }
    expect(wine).not.toBe('');
    await browser.click(`a[data-goes-with="${wine}"]`);
    await browser.waitForUrl(`/wine/${wine}/dishes`);
    await browser.waitForPageText('Goes with');
    expect(await browser.url()).toContain(`sid=${SID}`);
    // the sommelier's pairs lead, each with the seal; the engine's dishes have none
    // agent-browser prints the value of `eval` as JSON already
    const tiers = JSON.parse((await browser.run('eval', '[...document.querySelectorAll("li[data-dish]")].map((li) => [li.getAttribute("data-tier"), !!li.querySelector("[data-seal=sommelier]")])')).trim()) as Array<[string, boolean]>;
    expect(tiers.length).toBeGreaterThan(0);
    // the wine may be no dish's primary wine, so the first pair is tier 0 or 1 — always with the seal
    expect(tiers[0][0]).not.toBe('2');
    expect(tiers[0][1]).toBe(true);
    for (const [tier, seal] of tiers) expect(seal).toBe(tier !== '2');
    expect([...tiers.map((x) => x[0])]).toEqual([...tiers.map((x) => x[0])].sort());
    expect(await browser.count('[data-pick]')).toBe(0);
    // the one explanation opens without a script
    expect(await browser.count('details[data-explain="wineDishes"]:not([open])')).toBe(1);
    await browser.click('details[data-explain="wineDishes"] summary');
    await browser.waitForPageText('A dish the sommelier ruled out for this wine is never shown.');

    // a dish opens G7 for this wine with that dish: the match box and "Choose this wine"
    const dish = (await attr('li[data-dish]', 'data-dish'))!;
    await browser.click(`li[data-dish="${dish}"] a`);
    await browser.waitForUrl(`dish=${dish}`);
    await browser.waitForPageText('Choose this wine');
    expect(await browser.count('a[data-goes-with]')).toBe(1);
  });

  it('the filters are links: colour narrows the list and stays open; a budget nothing fits offers to clear the filters', async () => {
    await browser.open(`${baseUrl()}/r/halka/wines?sid=${SID}`);
    await browser.waitForPageText('Wine list');
    const all = await browser.count('li[data-wine]');
    await browser.click('details summary');
    await browser.click(`a[href="/r/halka/wines?styles=red&sid=${SID}"]`);
    await browser.waitForUrl('styles=red');
    await browser.waitForPageText('Filters · 1');
    const reds = await browser.count('li[data-wine]');
    expect(reds).toBeGreaterThan(0);
    expect(reds).toBeLessThan(all);
    expect(await browser.count('details[open]')).toBe(1);
    // every wine left is red: its section is the only one
    expect(await browser.count('section[id^="style-"]')).toBe(1);
    expect(await browser.count('section#style-red')).toBe(1);

    await browser.open(`${baseUrl()}/r/halka/wines?maxPrice=1&sid=${SID}`);
    await browser.waitForPageText('No wine fits your filters');
    expect(await browser.count('li[data-wine]')).toBe(0);
    await browser.click(`a[href="/r/halka/wines?sid=${SID}"]`);
    await browser.waitForUrl(`/r/halka/wines?sid=${SID}`);
    await browser.waitForPageText('What does it go with?');
    expect(await browser.count('li[data-wine]')).toBe(all);
  });

  it('an inactive wine, a wine under another restaurant’s address and an unknown wine answer 404 on the dishes page', async () => {
    const [inactive] = await queryDatabase<{ id: string }>(db(), `select w.id from wine w join restaurant r on r.id = w.restaurant_id where r.slug = 'halka' and not w.active and w.deleted_at is null order by w.id limit 1`);
    const [active] = await queryDatabase<{ id: string }>(db(), `select w.id from wine w join restaurant r on r.id = w.restaurant_id where r.slug = 'halka' and w.active and w.deleted_at is null order by w.id limit 1`);
    expect(inactive?.id && active?.id).toBeTruthy();
    // positive control: the active wine answers 200 under its own restaurant
    expect((await fetch(`${baseUrl()}/r/halka/wine/${active!.id}/dishes`, { headers: { 'x-wine-match-synthetic': '1' } })).status).toBe(200);
    for (const path of [
      `/r/halka/wine/${inactive!.id}/dishes`,
      `/r/${NEW_RESTAURANT.slug}/wine/${active!.id}/dishes`,
      '/r/halka/wine/00000000-0000-4000-8000-000000000000/dishes',
      '/r/halka/wine/not-a-uuid/dishes'
    ]) {
      expect((await fetch(`${baseUrl()}${path}`, { headers: { 'x-wine-match-synthetic': '1' } })).status, path).toBe(404);
    }
    await browser.open(`${baseUrl()}/r/halka/wine/${inactive!.id}/dishes`);
    await browser.waitForPageText('This menu isn’t available');
  });
});
