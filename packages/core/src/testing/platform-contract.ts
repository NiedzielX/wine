import type { ContractRunner, OnceRunner } from './contract-types';
import type { DemoDataset } from '../demo/dataset';
import type { AuditEntry } from '../ports/platform';
import type { Repositories } from '../ports/repositories';

/**
 * Behaviour of the platform ports (spec 2026-11-04-platform-admin-and-multi-venue, R7, R12, Q12, AC4, AC5, AC7), held to
 * one contract for memory and PostgreSQL: a status change and its audit entry are one transaction, the trail is listed
 * `at desc, id desc`, the details whitelist refuses an unknown key, the last staff account cannot be revoked.
 * Uses the second restaurant of the file, and puts its status back at the end.
 */
let n = 0;
/** Ids no generator of the data source produces (they are written only here). */
const auditId = () => `a0d17000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

export function platformContract(t: OnceRunner | ContractRunner, ctx: () => { repos: Repositories; ds: DemoDataset; secondRestaurant: () => Promise<string> }): void {
  const entry = (over: Partial<AuditEntry> & Pick<AuditEntry, 'action' | 'targetType' | 'targetId'>): AuditEntry => ({
    id: auditId(), at: '2026-12-05T10:00:00.000Z', actorUserId: null, actorName: 'Operator', restaurantId: null, organizationId: null, details: {}, ...over
  });
  const statusEntry = (restaurantId: string, action: 'restaurant.suspended' | 'restaurant.reactivated' | 'restaurant.archived', over: Partial<AuditEntry> = {}) =>
    entry({ action, targetType: 'restaurant', targetId: restaurantId, restaurantId, details: { reason: 'Contract test' }, ...over });

  t.describe('platform: status change with its audit entry (AC4)', () => {
    t.it('changes the status, raises status_version and writes the entry; a stale version is a conflict and writes nothing', async () => {
      const { repos } = ctx();
      const id = await ctx().secondRestaurant();
      const platform = repos.platformWriteRepository;
      const before = (await platform.restaurantStatus(id))!;
      const first = statusEntry(id, 'restaurant.suspended', { at: '2026-12-05T10:00:01.000Z' });
      t.expect(await platform.setRestaurantStatus(id, { status: 'paused', expectedVersion: before.statusVersion }, first))
        .toEqual({ status: 'paused', statusVersion: before.statusVersion + 1 });
      t.expect(await platform.restaurantStatus(id)).toEqual({ status: 'paused', statusVersion: before.statusVersion + 1 });
      t.expect(await repos.auditLogRepository.list({ target: { type: 'restaurant', id } })).toEqual([first]);

      // a failed change (stale version, unknown restaurant) leaves no entry behind
      await t.expect(platform.setRestaurantStatus(id, { status: 'active', expectedVersion: before.statusVersion }, statusEntry(id, 'restaurant.reactivated'))).rejects.toMatchObject({ name: 'VersionConflictError' });
      const ghost = '00000000-0000-4000-8000-00000000dead';
      await t.expect(platform.setRestaurantStatus(ghost, { status: 'paused', expectedVersion: 1 }, statusEntry(ghost, 'restaurant.suspended'))).rejects.toMatchObject({ name: 'NotFoundError' });
      t.expect(await repos.auditLogRepository.list({ target: { type: 'restaurant', id } })).toEqual([first]);
      t.expect(await repos.auditLogRepository.list({ target: { type: 'restaurant', id: ghost } })).toEqual([]);
      t.expect(await platform.restaurantStatus(id)).toEqual({ status: 'paused', statusVersion: before.statusVersion + 1 });

      // a failed insert of the entry (its id is taken: the primary key refuses it) undoes the change of status
      await t.expect(platform.setRestaurantStatus(id, { status: before.status, expectedVersion: before.statusVersion + 1 }, { ...statusEntry(id, 'restaurant.reactivated'), id: first.id })).rejects.toMatchObject({});
      t.expect(await platform.restaurantStatus(id)).toEqual({ status: 'paused', statusVersion: before.statusVersion + 1 });
      t.expect((await repos.auditLogRepository.list({ target: { type: 'restaurant', id } })).map((e) => e.id)).toEqual([first.id]);

      // back to where it was, with a second entry: listed newest first
      const back = statusEntry(id, 'restaurant.reactivated', { at: '2026-12-05T10:00:02.000Z' });
      await platform.setRestaurantStatus(id, { status: before.status, expectedVersion: before.statusVersion + 1 }, back);
      t.expect((await repos.auditLogRepository.list({ target: { type: 'restaurant', id } })).map((e) => e.id)).toEqual([back.id, first.id]);
      t.expect(await platform.restaurantStatus(id)).toEqual({ status: before.status, statusVersion: before.statusVersion + 2 });
    });

    t.it('refuses an entry that is not about this restaurant, or carries a detail key outside the whitelist, before changing anything (AC5)', async () => {
      const { repos, ds } = ctx();
      const id = await ctx().secondRestaurant();
      const platform = repos.platformWriteRepository;
      const before = (await platform.restaurantStatus(id))!;
      await t.expect(platform.setRestaurantStatus(id, { status: 'paused', expectedVersion: before.statusVersion }, statusEntry(ds.restaurant.id, 'restaurant.suspended'))).rejects.toMatchObject({ code: 'audit_target_mismatch' });
      await t.expect(platform.setRestaurantStatus(id, { status: 'paused', expectedVersion: before.statusVersion }, statusEntry(id, 'restaurant.suspended', { details: { password: 'x' } as never }))).rejects.toMatchObject({ code: 'invalid_audit_details' });
      await t.expect(platform.setRestaurantStatus(id, { status: 'paused', expectedVersion: before.statusVersion }, statusEntry(id, 'restaurant.suspended', { details: { reason: 'mail me at a@b.pl' } }))).rejects.toMatchObject({ code: 'invalid_audit_details' });
      await t.expect(platform.setRestaurantStatus(id, { status: 'paused', expectedVersion: before.statusVersion }, statusEntry(id, 'billing.unknown' as never))).rejects.toMatchObject({ code: 'invalid_audit_action' });
      t.expect(await platform.restaurantStatus(id)).toEqual(before);
    });

    t.it('lists the trail at desc, id desc, with filters and a cursor', async () => {
      const { repos, ds } = ctx();
      const users = ds.users.slice(0, 2);
      // two staff changes at the same instant: the id breaks the tie
      const at = '2026-12-05T11:00:00.000Z';
      const a = entry({ action: 'platform.staff_granted', targetType: 'user', targetId: users[0].id, at });
      const b = entry({ action: 'platform.staff_granted', targetType: 'user', targetId: users[1].id, at });
      t.expect(await repos.platformWriteRepository.setStaff(users[0].id, true, a)).toEqual({ changed: true });
      t.expect(await repos.platformWriteRepository.setStaff(users[1].id, true, b)).toEqual({ changed: true });
      const staffGrants = await repos.auditLogRepository.list({ action: 'platform.staff_granted' });
      t.expect(staffGrants.map((e) => e.id)).toEqual([b.id, a.id]);
      t.expect((await repos.auditLogRepository.list({ action: 'platform.staff_granted', before: { at: b.at, id: b.id } })).map((e) => e.id)).toEqual([a.id]);
      t.expect((await repos.auditLogRepository.list({ action: 'platform.staff_granted', limit: 1 })).map((e) => e.id)).toEqual([b.id]);
      t.expect(await repos.auditLogRepository.list({ action: 'platform.staff_granted', from: '2026-12-05T11:00:00.001Z' })).toEqual([]);
      t.expect((await repos.auditLogRepository.list({ action: 'platform.staff_granted', to: at })).map((e) => e.id)).toEqual([b.id, a.id]);
    });

    t.it('grants and revokes staff with an entry each; the last staff account stays; repeating a grant changes nothing (AC7)', async () => {
      const { repos, ds } = ctx();
      const [u0, u1] = ds.users;
      const platform = repos.platformWriteRepository;
      // the previous case left u0 and u1 staff
      t.expect(await platform.setStaff(u0.id, true, entry({ action: 'platform.staff_granted', targetType: 'user', targetId: u0.id }))).toEqual({ changed: false });
      const revoke = entry({ action: 'platform.staff_revoked', targetType: 'user', targetId: u1.id, at: '2026-12-05T12:00:00.000Z' });
      t.expect(await platform.setStaff(u1.id, false, revoke)).toEqual({ changed: true });
      const last = entry({ action: 'platform.staff_revoked', targetType: 'user', targetId: u0.id, at: '2026-12-05T12:00:01.000Z' });
      await t.expect(platform.setStaff(u0.id, false, last)).rejects.toMatchObject({ code: 'last_staff' });
      await t.expect(platform.setStaff('00000000-0000-4000-8000-00000000dead', true, entry({ action: 'platform.staff_granted', targetType: 'user', targetId: '00000000-0000-4000-8000-00000000dead' }))).rejects.toMatchObject({ name: 'NotFoundError' });
      // a revoke named as a grant is refused
      await t.expect(platform.setStaff(u1.id, true, entry({ action: 'platform.staff_revoked', targetType: 'user', targetId: u1.id }))).rejects.toMatchObject({ code: 'invalid_audit_action' });
      const revokes = await repos.auditLogRepository.list({ action: 'platform.staff_revoked' });
      t.expect(revokes.map((e) => e.id)).toEqual([revoke.id]);
    });
  });
}
