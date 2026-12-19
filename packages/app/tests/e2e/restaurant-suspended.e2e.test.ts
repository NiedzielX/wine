import { queryDatabase } from '@wine-match/testkit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BISTRO, HALKA, assertTablesCovered, base, bistroOwner, bistroSommelier, db, digest, errorCode, get, halkaManager, halkaSommelier, origin, payload, send, snapshotDatabase, type Session } from './boundaries';

/**
 * docs/security/threat-model.md T-45 (spec 2026-11-04-platform-admin-and-multi-venue, F1: R5, R6, R17, AC3): a paused or archived
 * restaurant serves nobody. Guests get G15 on EVERY page (HTTP 200, `noindex`, `no-store`, the name only, no menu, no "AI"), the
 * three public API routes 403 `restaurant_unavailable`, its staff can still sign in but every dashboard read and write is 403
 * `restaurant_suspended` ("Account paused"); nothing is recorded or issued, and no row changes. The other restaurant keeps working
 * throughout (positive control for both), and the same calls work again after the restaurant is resumed.
 *
 * F1 has no platform screen yet (F2): the test pauses the restaurant the way the operator's port does, with one SQL update of
 * `status` and `status_version`. The file records the database first and puts it back at the end (other files assume the seed).
 */
const SID = '0b0d0a11-2222-4333-8444-999999999999';
let restoreDatabase: (() => Promise<void>) | undefined;
let marta: Session; let tomasz: Session; let anna: Session; let sonia: Session;
let dishes: Array<{ id: string; name: string }>;
let wine: { id: string; name: string };

const setStatus = async (slug: string, status: string) =>
  queryDatabase(db(), `update restaurant set status = $1, status_version = status_version + 1 where slug = $2`, [status, slug]);
const raw = (path: string, init?: RequestInit) => fetch(`${base()}${path}`, { redirect: 'manual', ...init });
const tableInit = (slug: string, ids: string[]): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', origin: origin() }, body: JSON.stringify({ restaurantSlug: slug, dishIds: ids }) });

/** Every guest page of a restaurant, the waiter's included (Q4: "każda strona /r/{slug}/…"). */
const guestPages = (slug: string) => {
  const [d1, d2, d3] = dishes;
  const q = `sid=${SID}`;
  return [
    `/r/${slug}?${q}`, `/r/${slug}/menu?${q}`, `/r/${slug}/menu?lang=pl&${q}`, `/r/${slug}/dish/${d1.id}/wines?${q}`,
    `/r/${slug}/wine/${wine.id}?dish=${d1.id}&${q}`, `/r/${slug}/selected/${wine.id}?dish=${d1.id}&serving=bottle&${q}`,
    `/r/${slug}/table?${q}`, `/r/${slug}/table/result?dishes=${[d1.id, d2.id, d3.id].join(',')}&${q}`, `/r/${slug}/how-it-works?${q}`,
    `/r/${slug}/staff?dish=${d1.id}&${q}`, `/r/${slug}/staff?code=A12&${q}`, `/r/${slug}/staff/table?dishes=${[d1.id, d2.id].join(',')}&${q}`
  ];
};
/** The three public routes (Q4). */
const publicApi = (slug: string): Array<[string, RequestInit | undefined]> => [
  [`/api/v1/public/restaurants/${slug}/menu`, undefined],
  [`/api/v1/dishes/${dishes[0].id}/recommendations?restaurant=${slug}`, undefined],
  ['/api/v1/recommendations/table', tableInit(slug, dishes.slice(0, 2).map((d) => d.id))]
];

beforeAll(async () => {
  restoreDatabase = await snapshotDatabase();
  await assertTablesCovered();
  [marta, tomasz, anna, sonia] = await Promise.all([halkaSommelier(), halkaManager(), bistroOwner(), bistroSommelier()]);
  dishes = await queryDatabase<{ id: string; name: string }>(db(), `select d.id, d.name from dish d join restaurant r on r.id = d.restaurant_id where r.slug = $1 and d.status = 'published' and d.deleted_at is null and d.category <> 'Desserts' order by d.name limit 3`, [HALKA]);
  [wine] = await queryDatabase<{ id: string; name: string }>(db(), `select w.id, w.name from wine w join restaurant r on r.id = w.restaurant_id where r.slug = $1 and w.active and w.deleted_at is null order by w.name limit 1`, [HALKA]);
  expect(dishes).toHaveLength(3);
});
afterAll(async () => { await restoreDatabase?.(); });

describe('a paused or archived restaurant (threat model T-45)', () => {
  it('T-45: a paused restaurant shows G15 to guests, 403 restaurant_unavailable on the public API and restaurant_suspended to its staff, changes no row, and works again when resumed', async () => {
    // 1. positive control for BOTH restaurants while Halka is active: the very calls refused below work
    for (const path of guestPages(HALKA)) {
      const res = await raw(path);
      expect(res.status, path).toBe(200);
      expect(await res.text(), path).not.toContain('data-guest-unavailable');
    }
    for (const [path, init] of publicApi(HALKA)) expect((await raw(path, init)).status, path).toBe(200);
    expect((await get(marta, `/api/v1/restaurants/${HALKA}/pairings`)).status).toBe(200);
    expect((await send(marta, 'PATCH', `/api/v1/wines/${wine.id}?restaurant=${HALKA}`, { active: true })).status).toBe(200);
    expect((await get(marta, `/admin/${HALKA}`)).status).toBe(200);
    expect((await get(sonia, `/api/v1/restaurants/${BISTRO}/pairings`)).status).toBe(200);
    expect((await raw(`/api/v1/public/restaurants/${BISTRO}/menu`)).status).toBe(200);
    const halkaBefore = {
      pairings: await payload(marta, `/api/v1/restaurants/${HALKA}/pairings`),
      menu: await (await raw(`/api/v1/public/restaurants/${HALKA}/menu`)).text()
    };

    // 2. pause Halka (the operator's port in F1); a fresh sign-in of its staff still works (it writes a session and the last
    // sign-in, so it comes before the state is recorded); the state before the attempts: Bistro's payloads and every table
    await setStatus(HALKA, 'paused');
    const fresh = await halkaSommelier();
    const before = {
      bistroPairings: await payload(sonia, `/api/v1/restaurants/${BISTRO}/pairings`),
      bistroTeam: await payload(anna, `/api/v1/restaurants/${BISTRO}/team`),
      bistroMenu: await (await raw(`/api/v1/public/restaurants/${BISTRO}/menu`)).text(),
      tables: await digest()
    };

    // 3. guests: G15 on every page, 200, noindex, no-store, the name only, nothing of the menu, no "AI", the default look
    for (const path of guestPages(HALKA)) {
      const res = await raw(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('cache-control') ?? '', path).toContain('no-store');
      const html = await res.text();
      expect(html, path).toContain('data-guest-unavailable');
      expect(html, path).toContain('Halka');
      expect(html, path).toMatch(/<meta name="robots" content="noindex, nofollow"/);
      expect(html, path).not.toMatch(/\bAI\b/);
      for (const d of dishes) expect(html, `${path}: ${d.name}`).not.toContain(d.name);
      expect(html, path).not.toContain(wine.name);
      expect(html, path).not.toContain('data-theme-heading="');
    }
    expect(await (await raw(`/r/${HALKA}?lang=pl&sid=${SID}`)).text()).toContain('Rekomendacje są chwilowo niedostępne');
    expect(await (await raw(`/r/${HALKA}?lang=en&sid=${SID}`)).text()).toContain('Recommendations are not available right now');

    // 4. the public API: 403 restaurant_unavailable, never cached, nothing of the restaurant
    for (const [path, init] of publicApi(HALKA)) {
      const res = await raw(path, init);
      expect(res.status, path).toBe(403);
      expect(res.headers.get('cache-control'), path).toBe('no-store');
      const text = await res.text();
      expect(JSON.parse(text).error.code, path).toBe('restaurant_unavailable');
      for (const d of dishes) expect(text, path).not.toContain(d.name);
    }

    // 5. staff: sign-in still works (above), every read and write of the dashboard and its API is 403 restaurant_suspended
    const me = (await (await get(fresh, '/api/v1/auth/me')).json()) as { memberships: Array<{ restaurantSlug: string; restaurantStatus: string }>; platform: { staff: boolean } };
    expect(me.memberships).toEqual([expect.objectContaining({ restaurantSlug: HALKA, restaurantStatus: 'paused' })]);
    expect(me.platform).toEqual({ staff: false });
    for (const [who, s] of [['marta', marta], ['tomasz', tomasz]] as Array<[string, Session]>) {
      for (const path of [`/api/v1/restaurants/${HALKA}/pairings`, `/api/v1/restaurants/${HALKA}/team`, `/api/v1/restaurants/${HALKA}/picks`]) {
        const res = await get(s, path);
        expect(res.status, `${who} ${path}`).toBe(403);
        expect(await errorCode(res), `${who} ${path}`).toBe('restaurant_suspended');
      }
      const page = await get(s, `/admin/${HALKA}`);
      expect(page.status, `${who} dashboard`).toBe(403);
      const html = await page.text();
      expect(html, `${who} dashboard`).toContain('Account paused');
      for (const d of dishes) expect(html, `${who} dashboard: ${d.name}`).not.toContain(d.name);
    }
    const writes: Array<[string, Response]> = [
      ['wine toggle', await send(marta, 'PATCH', `/api/v1/wines/${wine.id}?restaurant=${HALKA}`, { active: false })],
      ['publish', await send(marta, 'POST', `/api/v1/restaurants/${HALKA}/publish`, {})],
      ['invite', await send(tomasz, 'POST', `/api/v1/restaurants/${HALKA}/invitations`, { email: 'paused@bound-e2e.example', role: 'sommelier' })]
    ];
    for (const [name, res] of writes) {
      expect(res.status, name).toBe(403);
      expect(await errorCode(res), name).toBe('restaurant_suspended');
    }
    // a stranger is told nothing of the status: the Bistro owner on Halka's API still gets plain `forbidden`
    const stranger = await get(anna, `/api/v1/restaurants/${HALKA}/pairings`);
    expect(stranger.status).toBe(403);
    expect(await errorCode(stranger)).toBe('forbidden');

    // 6. the other restaurant works throughout (positive control for the second account during the pause)
    expect((await get(sonia, `/api/v1/restaurants/${BISTRO}/pairings`)).status).toBe(200);
    expect((await raw(`/r/${BISTRO}?sid=${SID}`)).status).toBe(200);

    // 7. state after the attempts: Bistro's payloads and every table digest as before (no event, no code, no change in Halka)
    const after = {
      bistroPairings: await payload(sonia, `/api/v1/restaurants/${BISTRO}/pairings`),
      bistroTeam: await payload(anna, `/api/v1/restaurants/${BISTRO}/team`),
      bistroMenu: await (await raw(`/api/v1/public/restaurants/${BISTRO}/menu`)).text(),
      tables: await digest()
    };
    expect(after).toEqual(before);

    // 8. resumed: the same calls work again, with the same data as before the pause
    await setStatus(HALKA, 'active');
    expect((await raw(`/r/${HALKA}/menu?sid=${SID}`)).status).toBe(200);
    expect(await (await raw(`/r/${HALKA}/menu?sid=${SID}`)).text()).not.toContain('data-guest-unavailable');
    expect(await payload(marta, `/api/v1/restaurants/${HALKA}/pairings`)).toBe(halkaBefore.pairings);
    expect(await (await raw(`/api/v1/public/restaurants/${HALKA}/menu`)).text()).toBe(halkaBefore.menu);
    expect((await get(marta, `/admin/${HALKA}`)).status).toBe(200);
  });

  it('T-45: an archived restaurant is closed the same way; an onboarding one serves as before', async () => {
    await setStatus(HALKA, 'archived');
    try {
      const page = await raw(`/r/${HALKA}?sid=${SID}`);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('data-guest-unavailable');
      const api = await raw(`/api/v1/public/restaurants/${HALKA}/menu`);
      expect(api.status).toBe(403);
      expect(await errorCode(api)).toBe('restaurant_unavailable');
      const staff = await get(marta, `/api/v1/restaurants/${HALKA}/pairings`);
      expect(staff.status).toBe(403);
      expect(await errorCode(staff)).toBe('restaurant_suspended');
      await setStatus(HALKA, 'onboarding');
      expect((await raw(`/api/v1/public/restaurants/${HALKA}/menu`)).status).toBe(200);
      expect(await (await raw(`/r/${HALKA}?sid=${SID}`)).text()).not.toContain('data-guest-unavailable');
      expect((await get(marta, `/api/v1/restaurants/${HALKA}/pairings`)).status).toBe(200);
    } finally {
      await setStatus(HALKA, 'active');
    }
  });
});
