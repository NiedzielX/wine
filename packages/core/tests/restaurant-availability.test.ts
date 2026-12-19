import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/auth-service';
import { authorize, authorizePlatform, can, canPlatform, PLATFORM_PERMISSIONS, type PlatformPermission, type Permission } from '../src/auth/permissions';
import { DEFAULT_AUTH_CONFIG, ROLES, type Principal, type Role } from '../src/auth/types';
import { buildDemoDataset } from '../src/demo/dataset';
import { DEMO_PASSWORD } from '../src/demo/users';
import type { RestaurantStatus } from '../src/domain/types';
import { ForbiddenError, NoPanelAccessError, RestaurantSuspendedError } from '../src/errors';
import { createLogger, memorySink } from '../src/logging/logger';
import { createMemoryRepositories, MemoryAuditLogRepository, MemoryAuthRepository, MemoryStore } from '../src/memory/memory-repositories';
import type { PasswordHasher, SessionTokens } from '../src/ports/auth';
import type { AuditEntry } from '../src/ports/platform';
import { CatalogService } from '../src/services/catalog/catalog-service';
import { RecommendationService } from '../src/services/guest/recommendation-service';
import { UsageEventService } from '../src/services/guest/usage-events';
import { assertValidAuditEntry, auditOrder } from '../src/services/platform/audit-log';
import { RecommendationCodeService } from '../src/services/recommendations/recommendation-code-service';
import { isServable, restaurantAvailability } from '../src/services/restaurants/availability';
import { RESERVED_SLUGS, validateSlug } from '../src/services/restaurants/restaurant-service';

/** Source text of the files the structural tests read (Vite inlines it at transform time). */
const SOURCES = import.meta.glob<string>(
  ['../src/services/guest/recommendation-service.ts', '../src/services/catalog/catalog-service.ts', '../src/services/recommendations/recommendation-code-service.ts', '../src/ports/platform.ts'],
  { query: '?raw', import: 'default', eager: true }
);
const source = (path: string): string => {
  const text = SOURCES[path];
  if (typeof text !== 'string') throw new Error(`no source for ${path}`);
  return text;
};
const recommendationServiceSource = source('../src/services/guest/recommendation-service.ts');
const catalogServiceSource = source('../src/services/catalog/catalog-service.ts');
const codeServiceSource = source('../src/services/recommendations/recommendation-code-service.ts');
const platformPortSource = source('../src/ports/platform.ts');

/** Spec 2026-11-04-platform-admin-and-multi-venue, phase F1 (AC1, AC2, AC3, AC5, AC6). */

const principal = (over: { role?: Role; status?: RestaurantStatus; staff?: boolean; memberships?: Principal['memberships'] } = {}): Principal => ({
  user: { id: 'u', email: 'u@x.test', name: 'U' },
  session: { id: 's', csrfToken: 'c', expiresAt: '2030-01-01T00:00:00.000Z' },
  memberships: over.memberships ?? (over.role ? [{ restaurantId: 'r1', restaurantSlug: 'halka', restaurantName: 'Halka', role: over.role, restaurantStatus: over.status ?? 'active' }] : []),
  platform: { staff: over.staff ?? false }
});

describe('platform permissions (AC1)', () => {
  it('lets platform staff through every platform permission, and refuses everyone else, a restaurant owner included', () => {
    for (const p of PLATFORM_PERMISSIONS) {
      expect(canPlatform(principal({ staff: true }), p)).toBe(true);
      expect(() => authorizePlatform(principal({ staff: true }), p)).not.toThrow();
      for (const role of ROLES) {
        expect(canPlatform(principal({ role }), p)).toBe(false);
        expect(() => authorizePlatform(principal({ role }), p)).toThrow(ForbiddenError);
      }
      expect(() => authorizePlatform(principal(), p)).toThrow(ForbiddenError);
    }
  });

  it('gives staff any later platform.* name (E15 appends its own), and nothing outside platform.*', () => {
    expect(canPlatform(principal({ staff: true }), 'platform.billing.view' as PlatformPermission)).toBe(true);
    expect(canPlatform(principal({ staff: true }), 'panel.view' as PlatformPermission)).toBe(false);
  });

  it('the restaurant matrix knows no platform permission: `can(role, …)` is false for every role', () => {
    for (const p of [...PLATFORM_PERMISSIONS, 'platform.billing.view']) for (const role of ROLES) expect(can(role, p as Permission)).toBe(false);
  });

  it('staff gives no access to a restaurant dashboard (Q2): `authorize` refuses a staff account without a membership', () => {
    expect(() => authorize(principal({ staff: true }), 'halka', 'panel.view')).toThrow(ForbiddenError);
  });
});

describe('authorize and the restaurant status (AC3, R6)', () => {
  it('refuses a member of a paused or archived restaurant with RestaurantSuspendedError, reads too', () => {
    for (const status of ['paused', 'archived'] as const) {
      for (const role of ['owner', 'manager', 'sommelier'] as const) {
        expect(() => authorize(principal({ role, status }), 'halka', 'panel.view')).toThrow(RestaurantSuspendedError);
      }
      try { authorize(principal({ role: 'owner', status }), 'halka', 'publish'); } catch (e) {
        expect(e).toMatchObject({ name: 'RestaurantSuspendedError', code: 'restaurant_suspended' });
      }
    }
  });

  it('serves onboarding and active as before; a stranger gets ForbiddenError whatever the status', () => {
    for (const status of ['onboarding', 'active'] as const) {
      expect(authorize(principal({ role: 'owner', status }), 'halka', 'panel.view').role).toBe('owner');
      expect(() => authorize(principal({ role: 'sommelier', status }), 'halka', 'team.manage')).toThrow(ForbiddenError);
    }
    expect(() => authorize(principal({ role: 'owner', status: 'paused' }), 'other', 'panel.view')).toThrow(ForbiddenError);
  });

  it('only one paused restaurant is closed: the other restaurant of the same person still works', () => {
    const p = principal({
      memberships: [
        { restaurantId: 'r1', restaurantSlug: 'halka', restaurantName: 'Halka', role: 'owner', restaurantStatus: 'paused' },
        { restaurantId: 'r2', restaurantSlug: 'second', restaurantName: 'Second', role: 'owner', restaurantStatus: 'active' }
      ]
    });
    expect(() => authorize(p, 'halka', 'panel.view')).toThrow(RestaurantSuspendedError);
    expect(authorize(p, 'second', 'panel.view').restaurantSlug).toBe('second');
  });

  it('isServable and restaurantAvailability: active and onboarding serve, paused and archived do not', () => {
    expect(['onboarding', 'active', 'paused', 'archived'].map((s) => isServable(s as RestaurantStatus))).toEqual([true, true, false, false]);
    expect(restaurantAvailability({ status: 'paused' })).toEqual({ available: false, reason: 'status' });
    expect(restaurantAvailability({ status: 'onboarding' })).toEqual({ available: true });
  });
});

const hasher: PasswordHasher = { dummyHash: 'plain:dummy', hash: async (p) => `plain:${p}`, verify: async (p, h) => h === `plain:${p}`, needsRehash: () => false };
let tokenSeq = 0;
const tokens: SessionTokens = { generate: () => { const token = `token-${++tokenSeq}`; return { token, hash: `h(${token})` }; }, hash: (t) => `h(${t})` };

describe('AuthService and platform staff (AC2, R1)', () => {
  let store: MemoryStore;
  let svc: AuthService;
  beforeEach(() => {
    const data = buildDemoDataset({ ids: 'uuid' });
    data.users.forEach((u) => { u.passwordHash = `plain:${DEMO_PASSWORD}`; });
    store = MemoryStore.from(data);
    let seq = 0;
    svc = new AuthService({
      authRepository: new MemoryAuthRepository(store), passwordHasher: hasher, sessionTokens: tokens, clock: { now: () => new Date('2026-12-05T10:00:00.000Z') },
      idGenerator: { uuid: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}` }, authConfig: DEFAULT_AUTH_CONFIG
    });
    store.users.push({ id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'staff@wine-match.test', name: 'Platform', passwordHash: `plain:${DEMO_PASSWORD}`, failedAttempts: 0, lockedUntil: null, lastLoginAt: null, isStaff: true });
    store.users.push({ id: 'aaaaaaaa-0000-4000-8000-000000000002', email: 'nobody@wine-match.test', name: 'Nobody', passwordHash: `plain:${DEMO_PASSWORD}`, failedAttempts: 0, lockedUntil: null, lastLoginAt: null, isStaff: false });
  });

  it('opens a session for a staff account without any membership, with platform.staff in the principal', async () => {
    const { token, principal: p } = await svc.login('staff@wine-match.test', DEMO_PASSWORD);
    expect(p.memberships).toEqual([]);
    expect(p.platform).toEqual({ staff: true });
    expect((await svc.authenticate(token))?.platform).toEqual({ staff: true });
  });

  it('still refuses an account without staff and without panel.view (NoPanelAccessError)', async () => {
    await expect(svc.login('nobody@wine-match.test', DEMO_PASSWORD)).rejects.toBeInstanceOf(NoPanelAccessError);
  });

  it('a revoked flag shows on the next authenticate; a restaurant member is not staff', async () => {
    const { token } = await svc.login('staff@wine-match.test', DEMO_PASSWORD);
    store.users.find((u) => u.email === 'staff@wine-match.test')!.isStaff = false;
    expect((await svc.authenticate(token))?.platform).toEqual({ staff: false });
    expect((await svc.login('marta@halka.pl', DEMO_PASSWORD)).principal.platform).toEqual({ staff: false });
  });

  it('lets the staff of a paused restaurant sign in (the dashboard then says the account is paused, R6)', async () => {
    store.restaurants[0].status = 'paused';
    const { principal: p } = await svc.login('marta@halka.pl', DEMO_PASSWORD);
    expect(p.memberships.map((m) => m.restaurantStatus)).toEqual(['paused']);
    expect(() => authorize(p, 'halka', 'panel.view')).toThrow(RestaurantSuspendedError);
  });
});

describe('guest services and a restaurant guests may not use (AC3, R5)', () => {
  const ds = buildDemoDataset({ ids: 'uuid' });
  const published = ds.dishes.filter((d) => d.status === 'published');
  const wine = ds.wines.find((w) => w.active)!;
  const clock = { now: () => new Date('2026-12-05T18:00:00.000Z') };
  let idSeq = 0;
  const idGenerator = { uuid: () => `bbbbbbbb-0000-4000-8000-${String(++idSeq).padStart(12, '0')}` };

  function setup(status: RestaurantStatus) {
    const store = MemoryStore.from(ds);
    store.restaurants[0].status = status;
    const repos = createMemoryRepositories(store);
    // counts every read of the published view: a suspended restaurant must never reach it (R17a)
    let viewReads = 0;
    const publishRepository = new Proxy(repos.publishRepository, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver) as unknown;
        return typeof v === 'function' ? (...args: unknown[]) => { viewReads++; return (v as (...a: unknown[]) => unknown).apply(target, args); } : v;
      }
    });
    const r = { ...repos, publishRepository };
    return {
      store, viewReads: () => viewReads,
      recommendations: new RecommendationService(r), catalog: new CatalogService(r),
      codes: new RecommendationCodeService({ ...r, clock, idGenerator, logger: createLogger(memorySink().sink) }),
      usage: new UsageEventService({ guestInteractionRepository: r.guestInteractionRepository, clock, idGenerator })
    };
  }

  for (const status of ['paused', 'archived'] as const) {
    it(`${status}: every guest read is null, nothing is issued or recorded, and the published view is never read`, async () => {
      const t = setup(status);
      const [d1, d2] = published;
      expect(await t.recommendations.forDish('halka', d1.id)).toBeNull();
      expect(await t.recommendations.wineDetails('halka', wine.id, d1.id)).toBeNull();
      expect(await t.recommendations.forTable('halka', [d1.id, d2.id])).toBeNull();
      expect(await t.recommendations.tableWineQuantity('halka', wine.id, [d1.id, d2.id], 2)).toBeNull();
      expect(await t.catalog.publishedMenu('halka')).toBeNull();
      expect(await t.catalog.publishedDish('halka', d1.id)).toBeNull();
      expect(await t.catalog.dishPairings('halka', d1.id)).toBeNull();
      const session = { id: 'cccccccc-0000-4000-8000-000000000001', isNew: true, source: 'qr' as const };
      expect(await t.codes.issue('halka', { session, source: 'guest', wineId: wine.id, serving: 'bottle', dishIds: [d1.id] })).toBeNull();
      expect(t.store.recommendationCodes).toEqual([]);
      expect(await t.codes.lookup('halka', 'A12')).toBeNull();
      await expect(t.codes.confirm('halka', 'A12', 'staff_view')).rejects.toMatchObject({ code: 'code_not_found' });
      await expect(t.codes.undo('halka', 'A12', 'staff_view')).rejects.toMatchObject({ code: 'code_not_found' });
      await t.usage.record(t.store.restaurants[0], session, [{ name: 'menu_viewed' }]);
      expect(t.store.guestInteractions).toEqual([]);
      expect(t.viewReads()).toBe(0);
    });
  }

  for (const status of ['onboarding', 'active'] as const) {
    it(`${status}: the guest services work as before (regression on the demo data)`, async () => {
      const t = setup(status);
      const [d1, d2] = published;
      const menu = await t.catalog.publishedMenu('halka');
      expect(menu?.dishes.map((d) => d.id).sort()).toEqual(published.map((d) => d.id).sort());
      expect((await t.recommendations.forDish('halka', d1.id))?.result.items.length).toBeGreaterThan(0);
      expect((await t.recommendations.forTable('halka', [d1.id, d2.id]))?.result).toBeTruthy();
      const session = { id: 'cccccccc-0000-4000-8000-000000000002', isNew: true, source: 'qr' as const };
      expect(await t.codes.issue('halka', { session, source: 'guest', wineId: wine.id, serving: 'bottle', dishIds: [d1.id] })).toMatchObject({ code: expect.any(String) });
      await t.usage.record(t.store.restaurants[0], session, [{ name: 'menu_viewed' }]);
      expect(t.store.guestInteractions.map((e) => e.name)).toEqual(['guest_session_started', 'menu_viewed']);
    });
  }
});

/**
 * The structure behind R5: a guest method never reads the restaurant with a bare `findBySlug`; it goes through
 * `servableBySlug` (directly or by a private helper that does). A new method that reads `findBySlug` in these files must
 * be a dashboard read and be named here, so a new guest method cannot skip the gate by accident.
 */
describe('guest services read the restaurant only through restaurantAvailability (AC3, structural)', () => {
  /** Method name → body, for every method of the classes in a source file. */
  function methods(source: string): Map<string, string> {
    const out = new Map<string, string>();
    const starts = [...source.matchAll(/^ {2}(?:private |static )?(?:async )?(\w+)\s*(?:<[^>]*>)?\(/gm)].filter((m) => !['if', 'for', 'while', 'switch', 'return', 'constructor'].includes(m[1]));
    starts.forEach((m, i) => out.set(m[1], source.slice(m.index!, starts[i + 1]?.index ?? source.length)));
    return out;
  }
  const files: Array<{ name: string; source: string; guest: string[]; panel: string[] }> = [
    { name: 'RecommendationService', source: recommendationServiceSource, guest: ['view', 'forDish', 'wineDetails', 'forTable', 'tableWineQuantity'], panel: [] },
    { name: 'CatalogService', source: catalogServiceSource, guest: ['publishedMenu', 'publishedDish', 'dishPairings'], panel: [] },
    { name: 'RecommendationCodeService', source: codeServiceSource, guest: ['issue', 'lookup', 'confirm', 'undo', 'mark', 'find'], panel: ['pairStats', 'summary'] }
  ];

  for (const f of files) {
    it(`${f.name}: guest methods go through servableBySlug; only the named dashboard reads use findBySlug`, () => {
      const m = methods(f.source);
      for (const name of f.guest) expect(m.has(name), `${f.name}.${name} exists`).toBe(true);
      // the methods that reach servableBySlug, directly or through helpers of the class (closure over `this.helper(` calls)
      const gated = new Set<string>();
      for (const [name, body] of m) if (body.includes('servableBySlug(')) gated.add(name);
      for (let grew = true; grew;) {
        grew = false;
        for (const [name, body] of m) if (!gated.has(name) && [...gated].some((g) => body.includes(`this.${g}(`))) { gated.add(name); grew = true; }
      }
      for (const name of f.guest) {
        expect(m.get(name)!.includes('findBySlug('), `${f.name}.${name} must not call findBySlug`).toBe(false);
        expect(gated.has(name), `${f.name}.${name} reads the restaurant through servableBySlug`).toBe(true);
      }
      for (const [name, body] of m) if (body.includes('findBySlug(')) expect(f.panel, `${f.name}.${name} reads findBySlug: a guest method must use servableBySlug`).toContain(name);
    });
  }
});

describe('the platform trail (AC5)', () => {
  const entry = (over: Partial<AuditEntry> = {}): AuditEntry => ({
    id: 'a0d17000-0000-4000-8000-000000000001', at: '2026-12-05T10:00:00.000Z', actorUserId: null, actorName: 'Operator',
    action: 'platform.staff_granted', targetType: 'user', targetId: 'u1', restaurantId: null, organizationId: null, details: {}, ...over
  });

  it('AuditLogRepository has no update and no delete: the port declares list only, and so does the memory class', () => {
    const port = /export interface AuditLogRepository \{([\s\S]*?)\n\}/.exec(platformPortSource)?.[1] ?? '';
    const declared = [...port.matchAll(/^\s+(\w+)\s*\(/gm)].map((m) => m[1]);
    expect(declared).toEqual(['list']);
    const own = Object.getOwnPropertyNames(MemoryAuditLogRepository.prototype).filter((n) => n !== 'constructor');
    expect(own).toEqual(['list']);
  });

  it('refuses an unknown detail key, an unknown action, a non-scalar value, an address and a reason over 500 characters', () => {
    expect(() => assertValidAuditEntry(entry({ details: { reason: 'Owner asked', via: 'cli' } }))).not.toThrow();
    expect(() => assertValidAuditEntry(entry({ details: { token: 'x' } as never }))).toThrow(expect.objectContaining({ code: 'invalid_audit_details' }));
    expect(() => assertValidAuditEntry(entry({ action: 'billing.paid' as never }))).toThrow(expect.objectContaining({ code: 'invalid_audit_action' }));
    expect(() => assertValidAuditEntry(entry({ details: { reason: { nested: true } } as never }))).toThrow(expect.objectContaining({ code: 'invalid_audit_details' }));
    expect(() => assertValidAuditEntry(entry({ details: { name: 'anna@example.com' } }))).toThrow(expect.objectContaining({ code: 'invalid_audit_details' }));
    expect(() => assertValidAuditEntry(entry({ details: { reason: 'x'.repeat(501) } }))).toThrow(expect.objectContaining({ code: 'invalid_audit_details' }));
    expect(() => assertValidAuditEntry(entry({ details: { reason: 'x'.repeat(500) } }))).not.toThrow();
  });

  it('orders entries at desc, then id desc', () => {
    const list = [entry({ id: 'a', at: '2026-12-05T10:00:00.000Z' }), entry({ id: 'c', at: '2026-12-05T10:00:00.000Z' }), entry({ id: 'b', at: '2026-12-05T11:00:00.000Z' })];
    expect(list.sort(auditOrder).map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('reserved slugs (AC6)', () => {
  it('reserves platform and org beside the earlier words', () => {
    expect(validateSlug('platform')).toBe('reserved');
    expect(validateSlug('org')).toBe('reserved');
    expect(RESERVED_SLUGS).toEqual(expect.arrayContaining(['accept', 'reset', 'account', 'platform', 'org']));
    expect(validateSlug('platforma')).toBeNull();
  });
});
