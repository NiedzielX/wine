import type { MikroORM } from '@mikro-orm/postgresql';
import { buildDemoDataset, type AuditEntry } from '@wine-match/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { run as runCheck } from '../scripts/check-reserved-slugs';
import { OPERATOR_ACTOR, parseInput, run as runStaff } from '../scripts/platform-staff';
import { RestaurantEntity } from '../src/entities';
import { E14_RESERVED_SLUGS, Migration20261205110001_platform_staff_and_audit_log } from '../src/migrations/Migration20261205110001_platform_staff_and_audit_log';
import { PgAuditLogRepository, PgAuditRetentionRepository, PgPlatformWriteRepository } from '../src/repositories/platform';
import { freshDatabase, fulfilled, race, rejected, resetData } from './support/pg';

/**
 * Spec 2026-11-04-platform-admin-and-multi-venue, phase F1 on PostgreSQL: the migration (AC6), the staff commands (AC7),
 * the reserved-slug check (Q9), the operator's retention port and the last-staff race (AC4/AC5 are in `platformContract`,
 * run by `repositories.integration.test.ts`).
 */
const ds = buildDemoDataset({ ids: 'uuid' });
const baseUrl = inject('databaseUrl');

describe('E14 F1 on PostgreSQL', () => {
  let orm: MikroORM;
  let out: string[];
  let err: string[];
  const sql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) => orm.em.getConnection().execute<T[]>(text, params);
  // a closed ORM is what `run` leaves behind: give each run its own fork of the shared one, whose close is a no-op
  const openOrm = async () => ({ em: orm.em, close: async () => {} }) as unknown as MikroORM;
  let seq = 0;
  const uuid = () => `5a1f0000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  const now = () => new Date('2026-12-05T10:00:00.000Z');

  beforeAll(async () => { orm = await freshDatabase(baseUrl, 'platform'); });
  afterAll(async () => { await orm?.close(true); });
  beforeEach(async () => {
    await resetData(orm);
    out = []; err = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
    vi.spyOn(console, 'error').mockImplementation((...a) => { err.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  describe('migration (AC6)', () => {
    const columns = async () => (await sql<{ table_name: string; column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
      `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
       where (table_name = 'app_user' and column_name = 'is_staff') or (table_name = 'restaurant' and column_name = 'status_version') order by table_name`
    ));
    const auditTable = async () => (await sql<{ n: string }>("select count(*)::text as n from information_schema.tables where table_name = 'audit_log'"))[0].n === '1';
    const migration = () => new Migration20261205110001_platform_staff_and_audit_log(orm.em.getDriver(), orm.config);
    const step = async (m: Migration20261205110001_platform_staff_and_audit_log, fn: 'up' | 'down') => {
      m.reset();
      await m[fn]();
      for (const q of m.getQueries()) await m.execute(q);
    };

    it('adds app_user.is_staff (false), restaurant.status_version (1) and audit_log, additively', async () => {
      expect(await columns()).toEqual([
        { table_name: 'app_user', column_name: 'is_staff', data_type: 'boolean', is_nullable: 'NO', column_default: 'false' },
        { table_name: 'restaurant', column_name: 'status_version', data_type: 'integer', is_nullable: 'NO', column_default: '1' }
      ]);
      expect(await auditTable()).toBe(true);
      expect(await sql('select is_staff from app_user')).toEqual(ds.users.map(() => ({ is_staff: false })));
      expect(await sql('select status_version from restaurant')).toEqual([{ status_version: 1 }]);
      // the CHECKs carry the whitelists of core
      await expect(sql(`insert into audit_log (id, at, actor_name, action, target_type, target_id) values (?, now(), 'x', 'billing.paid', 'user', ?)`, [uuid(), ds.users[0].id])).rejects.toThrow(/audit_log_action_check/);
      await expect(sql(`insert into audit_log (id, at, actor_name, action, target_type, target_id) values (?, now(), 'x', 'platform.staff_granted', 'dish', ?)`, [uuid(), ds.users[0].id])).rejects.toThrow(/audit_log_target_type_check/);
    });

    it('stops with a readable message when a restaurant has platform or org as its slug, and changes nothing; down and up again work', async () => {
      const m = migration();
      await step(m, 'down');
      expect(await auditTable()).toBe(false);
      expect(await columns()).toEqual([]);
      try {
        for (const slug of E14_RESERVED_SLUGS) {
          // plain SQL: after `down` the entity has a column the table lacks
          await sql(`insert into restaurant (id, slug, name, wine_director, settings, status, created_at, updated_at) values (?, ?, ?, 'z', '{}'::jsonb, 'active', now(), now())`, [uuid(), slug, `Clash ${slug}`]);
          await expect(step(m, 'up'), slug).rejects.toThrow(new RegExp(`stopped: a restaurant already uses a slug that is now reserved.*\\(${slug}\\).*restaurants:check-reserved.*Nothing was changed`));
          expect(await auditTable(), slug).toBe(false);
          expect(await columns(), slug).toEqual([]);
          await sql('delete from restaurant where slug = ?', [slug]);
        }
        await step(m, 'up');
        expect(await auditTable()).toBe(true);
        expect((await columns()).length).toBe(2);
      } finally {
        await sql("delete from restaurant where slug in ('platform', 'org')");
        if (!(await auditTable())) await step(m, 'up');
      }
    });
  });

  describe('platform:grant-staff / platform:revoke-staff (AC7)', () => {
    const staff = async () => (await sql<{ email: string }>('select email from app_user where is_staff order by email')).map((r) => r.email);
    const trail = async () => sql<{ action: string; target_id: string; actor_user_id: string | null; actor_name: string; details: unknown }>('select action, target_id, actor_user_id, actor_name, details from audit_log order by at, id');
    const marta = ds.users.find((u) => u.key === 'marta')!;
    const other = ds.users.find((u) => u.key !== 'marta')!;

    it('grants the flag to an existing account and writes platform.staff_granted with the operator as author', async () => {
      expect(await runStaff('grant', ['--email', '  MARTA@halka.pl '], { openOrm, now, uuid })).toBe(0);
      expect(await staff()).toEqual(['marta@halka.pl']);
      expect(await trail()).toEqual([{ action: 'platform.staff_granted', target_id: marta.id, actor_user_id: null, actor_name: OPERATOR_ACTOR, details: { via: 'cli' } }]);
      expect(out.join('\n')).toContain('is now platform staff');
      // repeating it changes nothing and writes no second entry
      expect(await runStaff('grant', ['--email', 'marta@halka.pl'], { openOrm, now, uuid })).toBe(0);
      expect((await trail()).length).toBe(1);
    });

    it('refuses an account that does not exist and a malformed address: exit 1, nothing written', async () => {
      expect(await runStaff('grant', ['--email', 'nobody@halka.pl'], { openOrm, now, uuid })).toBe(1);
      expect(err.join('\n')).toContain('no account with this e-mail');
      expect(await runStaff('grant', ['--email', 'not-an-address'], { openOrm, now, uuid })).toBe(1);
      expect(await runStaff('grant', [], { openOrm, now, uuid })).toBe(1);
      expect(await staff()).toEqual([]);
      expect(await trail()).toEqual([]);
    });

    it('revokes a staff account with platform.staff_revoked, and refuses to revoke the last one', async () => {
      await runStaff('grant', ['--email', marta.email], { openOrm, now, uuid });
      await runStaff('grant', ['--email', other.email], { openOrm, now, uuid });
      expect(await runStaff('revoke', ['--email', other.email], { openOrm, now, uuid })).toBe(0);
      expect(await staff()).toEqual([marta.email]);
      expect(await runStaff('revoke', ['--email', marta.email], { openOrm, now, uuid })).toBe(1);
      expect(err.join('\n')).toContain('last platform staff account');
      expect(await staff()).toEqual([marta.email]);
      expect((await trail()).map((e) => e.action)).toEqual(['platform.staff_granted', 'platform.staff_granted', 'platform.staff_revoked']);
    });

    it('two revocations at once with two staff accounts: one wins, the other is refused, one staff account remains (the lock)', async () => {
      for (let round = 0; round < 5; round++) {
        await resetData(orm);
        await sql('update app_user set is_staff = true where id in (?, ?)', [marta.id, other.id]);
        const revoke = (userId: string) => () => new PgPlatformWriteRepository({ em: orm.em.fork() }).setStaff(userId, false, {
          id: uuid(), at: now().toISOString(), actorUserId: null, actorName: OPERATOR_ACTOR, action: 'platform.staff_revoked', targetType: 'user', targetId: userId, restaurantId: null, organizationId: null, details: {}
        } satisfies AuditEntry);
        const results = await race(revoke(marta.id), revoke(other.id));
        expect(fulfilled(results), `round ${round}`).toHaveLength(1);
        expect(rejected(results)[0].reason, `round ${round}`).toMatchObject({ code: 'last_staff' });
        expect((await sql('select 1 from app_user where is_staff')).length, `round ${round}`).toBe(1);
        expect((await sql("select 1 from audit_log where action = 'platform.staff_revoked'")).length, `round ${round}`).toBe(1);
      }
    });

    it('parses the arguments without the database', () => {
      expect(parseInput('grant', ['--email', ' A@B.pl '])).toEqual({ email: 'a@b.pl', errors: [] });
      expect(parseInput('grant', ['--mail', 'a@b.pl']).email).toBeNull();
      expect(parseInput('revoke', ['x']).email).toBeNull();
    });
  });

  describe('restaurants:check-reserved (Q9)', () => {
    it('says nothing is reserved on the demo data (exit 0), and lists a clashing restaurant (exit 1) without changing it', async () => {
      expect(await runCheck({ openOrm })).toBe(0);
      expect(out.join('\n')).toContain('No restaurant uses a reserved slug');
      const em = orm.em.fork();
      em.create(RestaurantEntity, { id: uuid(), slug: 'org', name: 'Org Bistro', tagline: '', address: 'x', city: 'y', wineDirector: 'z', status: 'active', settings: { showUnreviewed: true, showScores: true } });
      await em.flush();
      const before = await sql('select id, slug, name, status from restaurant order by id');
      expect(await runCheck({ openOrm })).toBe(1);
      expect(out.join('\n')).toContain('reserved slug in use: org (Org Bistro)');
      expect(await sql('select id, slug, name, status from restaurant order by id')).toEqual(before);
    });
  });

  describe('retention port (operator only, Q12)', () => {
    it('deletes only entries older than the cut-off; the application port lists what is left', async () => {
      const w = new PgPlatformWriteRepository({ em: orm.em.fork() });
      const entry = (id: string, at: string, userId: string): AuditEntry => ({ id, at, actorUserId: null, actorName: OPERATOR_ACTOR, action: 'platform.staff_granted', targetType: 'user', targetId: userId, restaurantId: null, organizationId: null, details: {} });
      await w.setStaff(ds.users[0].id, true, entry(uuid(), '2024-01-01T00:00:00.000Z', ds.users[0].id));
      const kept = entry(uuid(), '2026-12-01T00:00:00.000Z', ds.users[1].id);
      await w.setStaff(ds.users[1].id, true, kept);
      expect(await new PgAuditRetentionRepository({ em: orm.em.fork() }).deleteBefore('2025-01-01T00:00:00.000Z')).toBe(1);
      expect((await new PgAuditLogRepository({ em: orm.em.fork() }).list()).map((e) => e.id)).toEqual([kept.id]);
    });
  });
});
