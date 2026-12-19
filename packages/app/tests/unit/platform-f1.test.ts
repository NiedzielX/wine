import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { RestaurantSuspendedError, type AuditEntry } from '@wine-match/core';
import { GET as me } from '@/app/api/v1/auth/me/route';
import { GET as publicMenu } from '@/app/api/v1/public/restaurants/[slug]/menu/route';
import { GET as dishRecommendations } from '@/app/api/v1/dishes/[dishId]/recommendations/route';
import { POST as tableRecommendations } from '@/app/api/v1/recommendations/table/route';
import { GET as pairingsList } from '@/app/api/v1/restaurants/[slug]/pairings/route';
import { POST as publishPost } from '@/app/api/v1/restaurants/[slug]/publish/route';
import { fromDomainError } from '@/server/api-auth';
import { SESSION_COOKIE, authorizeAction, forbiddenReason, requireAccess } from '@/server/auth';
import { createRequestScope } from '@/server/container';
import { domainError } from '@/server/domain-errors';
import { guestContext } from '@/server/guest-page';
import LoginPage from '@/app/(admin)/admin/login/page';
import { jsonReq, loginAs, req } from './helpers';

/** Spec 2026-11-04-platform-admin-and-multi-venue, phase F1, in the application (memory data source): R1, R5, R6, AC3, AC5. */
const URL0 = 'http://localhost:3000';
type NextState = { cookies: Map<string, string>; headers: Map<string, string>; ForbiddenSignal: new () => Error };
const state = () => (globalThis as unknown as { __wmNext: NextState }).__wmNext;

let seq = 0;
/** Pauses or resumes Halka through the same port the platform will use (F2), with its audit entry. */
async function setHalka(status: 'paused' | 'archived' | 'active' | 'onboarding') {
  const scope = await createRequestScope();
  try {
    const c = scope.cradle;
    const r = (await c.restaurantRepository.findBySlug('halka'))!;
    const current = (await c.platformWriteRepository.restaurantStatus(r.id))!;
    const entry: AuditEntry = {
      id: `f1000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, at: new Date().toISOString(), actorUserId: null, actorName: 'Test operator',
      action: status === 'paused' ? 'restaurant.suspended' : status === 'archived' ? 'restaurant.archived' : 'restaurant.reactivated',
      targetType: 'restaurant', targetId: r.id, restaurantId: r.id, organizationId: null, details: { reason: 'unit test' }
    };
    await c.platformWriteRepository.setRestaurantStatus(r.id, { status, expectedVersion: current.statusVersion }, entry);
    return r;
  } finally {
    await scope.dispose();
  }
}
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

afterEach(async () => {
  await setHalka('active').catch(() => undefined);
  state().cookies.clear();
  state().headers.clear();
});

describe('the container (AC5)', () => {
  it('registers the read-only audit port and the platform write port, and never the retention port', async () => {
    const scope = await createRequestScope();
    try {
      expect(Object.getOwnPropertyNames(Object.getPrototypeOf(scope.cradle.auditLogRepository)).filter((n) => n !== 'constructor')).toEqual(['list']);
      expect(typeof scope.cradle.platformWriteRepository.setRestaurantStatus).toBe('function');
    } finally {
      await scope.dispose();
    }
    const source = readFileSync(fileURLToPath(new URL('../../src/server/container.ts', import.meta.url)), 'utf8');
    // no code line names the retention port (the comment that says it is never registered is the only mention)
    const code = source.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*'));
    expect(code.filter((l) => /AuditRetention|deleteBefore/.test(l))).toEqual([]);
    expect(source).toContain('auditLogRepository: asClass(db.PgAuditLogRepository).scoped()');
  });
});

describe('domain errors (R6)', () => {
  it('RestaurantSuspendedError is recognised by name and answered 403 restaurant_suspended (not the default 400)', async () => {
    const e = new RestaurantSuspendedError();
    expect(domainError(e)).toMatchObject({ name: 'RestaurantSuspendedError', code: 'restaurant_suspended' });
    const res = fromDomainError(e)!;
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'restaurant_suspended', message: e.message } });
  });
});

describe('a paused restaurant in the app (R5, R6, AC3)', () => {
  it('the guest gate gives only the name, in the guest language; resumed, the context opens again', async () => {
    await setHalka('paused');
    const closed = await guestContext(Promise.resolve({}), { slug: 'halka' });
    expect(closed).toEqual({ unavailable: { name: 'Halka', locale: 'en' } });
    await setHalka('active');
    const open = await guestContext(Promise.resolve({}), { slug: 'halka' });
    expect(open.unavailable).toBeNull();
    expect('services' in open).toBe(true);
    // an unknown slug passes through: the page answers 404 itself
    expect((await guestContext(Promise.resolve({}), { slug: 'no-such-place' })).unavailable).toBeNull();
  });

  it('the three public routes answer 403 restaurant_unavailable with no-store, and 200 again when resumed', async () => {
    const scope = await createRequestScope();
    const dishes = (await scope.cradle.catalogService.publishedMenu('halka'))!.dishes;
    await scope.dispose();
    const calls = () => [
      publicMenu(req(`${URL0}/api/v1/public/restaurants/halka/menu`), params('halka')),
      dishRecommendations(req(`${URL0}/api/v1/dishes/${dishes[0].id}/recommendations?restaurant=halka`), { params: Promise.resolve({ dishId: dishes[0].id }) }),
      tableRecommendations(jsonReq(`${URL0}/api/v1/recommendations/table`, { restaurantSlug: 'halka', dishIds: [dishes[0].id, dishes[1].id] }))
    ];
    await setHalka('paused');
    for (const res of await Promise.all(calls())) {
      expect(res.status).toBe(403);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('restaurant_unavailable');
      expect(JSON.stringify(body)).not.toContain(dishes[0].name);
    }
    await setHalka('active');
    for (const res of await Promise.all(calls())) expect(res.status).toBe(200);
  });

  it('staff: sign-in works, auth/me shows the status, the API answers 403 restaurant_suspended for reads and writes', async () => {
    await setHalka('paused');
    const s = await loginAs('marta@halka.pl');
    const meBody = (await (await me(req(`${URL0}/api/v1/auth/me`, { cookie: s.cookie }))).json()) as { memberships: Array<{ restaurantStatus: string }>; platform: unknown };
    expect(meBody.memberships.map((m) => m.restaurantStatus)).toEqual(['paused']);
    expect(meBody.platform).toEqual({ staff: false });
    const read = await pairingsList(req(`${URL0}/x`, { cookie: s.cookie }), params('halka'));
    expect(read.status).toBe(403);
    expect(((await read.json()) as { error: { code: string } }).error.code).toBe('restaurant_suspended');
    const write = await publishPost(req(`${URL0}/x`, { cookie: s.cookie, 'x-csrf-token': s.csrf }, 'POST'), params('halka'));
    expect(write.status).toBe(403);
    expect(((await write.json()) as { error: { code: string } }).error.code).toBe('restaurant_suspended');
  });

  it('the dashboard layout refuses (403) and forbidden.tsx learns why; server actions get restaurant_suspended; strangers learn nothing', async () => {
    const s = await loginAs('marta@halka.pl');
    state().cookies.set(SESSION_COOKIE, s.token);
    state().headers.set('x-pathname', '/admin/halka/review');
    expect((await requireAccess('halka')).membership.restaurantStatus).toBe('active');
    expect(await forbiddenReason()).toBeNull();
    await setHalka('archived');
    // `requireAccess` is cached per request in React; a fresh request is a fresh module state here only through a new principal
    await expect(authorizeAction('halka', 'panel.view')).rejects.toMatchObject({ name: 'RestaurantSuspendedError' });
    await expect(authorizeAction('halka', 'publish')).rejects.toMatchObject({ code: 'restaurant_suspended' });
    expect(await forbiddenReason()).toEqual({ suspended: true, restaurantName: 'Halka' });
    // another path (not a restaurant of this person): no reason, "No access"
    state().headers.set('x-pathname', '/admin/bistro-nad-wisla');
    expect(await forbiddenReason()).toBeNull();
  });

  it('a signed-in account without a dashboard (a staff account before F2, a deactivated member) is not sent round in circles', async () => {
    // /admin sends such an account to /admin/login?error=no_panel_access; the sign-in page used to send every signed-in caller
    // back to /admin, so the browser looped until ERR_TOO_MANY_REDIRECTS (found while finishing F1: AC2 gives staff a session)
    const s = await loginAs('marta@halka.pl');
    state().cookies.set(SESSION_COOKIE, s.token);
    const page = LoginPage({ searchParams: Promise.resolve({ error: 'no_panel_access' }) });
    await expect(page).resolves.toBeTruthy();
    // any other visit of the sign-in page still sends a signed-in person on, as before
    await expect(LoginPage({ searchParams: Promise.resolve({}) })).rejects.toMatchObject({ name: 'RedirectSignal', url: '/admin' });
  });
});
