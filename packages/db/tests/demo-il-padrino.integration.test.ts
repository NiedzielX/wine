import { MikroORM } from '@mikro-orm/postgresql';
import { Migrator } from '@mikro-orm/migrations';
import { DEMO_PASSWORD } from '@wine-match/core';
import { createDatabase } from '@wine-match/testkit';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, inject, vi } from 'vitest';
import { DATA_DIR, DEMO_OWNER, run, type DemoDeps } from '../scripts/demo-il-padrino';
import { verifyPassword } from '../src/auth';
import { ormConfig } from '../src/config';
import { NodeImportFileParser } from '../src/import';
import { DemoSeeder } from '../src/seeders/DemoSeeder';

// demo:il-padrino on a fresh, migrated PostgreSQL database: one run puts the restaurant live (51 dishes, 19 wines,
// 102 reviewed pairs, a published version, the theme); a second run changes no row of any table
const baseUrl = inject('databaseUrl');
const migrationsPath = fileURLToPath(new URL('../src/migrations', import.meta.url));
const rootDir = fileURLToPath(new URL('../../../', import.meta.url));
const open = (url: string) => MikroORM.init(ormConfig({ clientUrl: url, extensions: [Migrator], migrations: { path: migrationsPath, transactional: true, allOrNothing: true, snapshot: false } }));
const OWNER_EMAIL = 'owner.private@example.com';
const PASSWORD = 'a private passphrase 2026';

const deps = (url: string): DemoDeps => ({
  openOrm: () => open(url),
  readFile: (name) => readFileSync(`${rootDir}${DATA_DIR}/${name}`),
  importFileParser: new NodeImportFileParser()
});

async function query(url: string, sql: string): Promise<Record<string, unknown>[]> {
  const orm = await open(url);
  try { return await orm.em.getConnection().execute(sql); } finally { await orm.close(true); }
}

/** md5 of every row of every application table: equal digests mean the run wrote nothing. */
async function digest(url: string): Promise<Record<string, string>> {
  const tables = (await query(url, `select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'mikro_orm_migrations' order by table_name`)).map((r) => String(r.table_name));
  const out: Record<string, string> = {};
  for (const t of tables) out[t] = String((await query(url, `select count(*) || ':' || coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), '') as d from "${t}" x`))[0].d);
  return out;
}

async function migrated(name: string): Promise<string> {
  const url = await createDatabase(baseUrl, name);
  const orm = await open(url);
  try { await orm.migrator.up(); } finally { await orm.close(true); }
  return url;
}

describe('demo:il-padrino on PostgreSQL', () => {
  let out: string[];
  let err: string[];
  beforeEach(() => {
    out = []; err = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
    vi.spyOn(console, 'error').mockImplementation((...a) => { err.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  describe('with a private owner (DEMO_OWNER_EMAIL + USER_PASSWORD)', () => {
    let url: string;
    let env: NodeJS.ProcessEnv;
    beforeAll(async () => {
      url = await migrated('demo_il_padrino');
      env = { DATABASE_URL: url, DEMO_OWNER_EMAIL: OWNER_EMAIL, USER_PASSWORD: PASSWORD };
    });

    it('puts the restaurant live in one run', async () => {
      expect(await run([], env, deps(url))).toBe(0);
      expect(err).toEqual([]);
      const [r] = await query(url, `select id, name, city, address, wine_director, status, content_locale, settings->'theme' as theme from restaurant where slug = 'il-padrino'`);
      expect(r).toMatchObject({ name: 'Il Padrino', city: 'Poznań', address: 'ul. Wrocławska 21', wine_director: 'Il Padrino', content_locale: 'en' });
      expect(['onboarding', 'active']).toContain(r.status);
      expect(r.theme).toEqual({ accent: 'dusty-blue', header: 'graphite', headingFont: 'serif-italic', demoSince: '2026-12-04' });
      const id = String(r.id);
      const [c] = await query(url, `select
        (select count(*) from dish where restaurant_id = '${id}' and deleted_at is null)::int as dishes,
        (select count(*) from dish where restaurant_id = '${id}' and status = 'draft')::int as drafts,
        (select count(*) from wine where restaurant_id = '${id}' and deleted_at is null)::int as wines,
        (select count(*) from pairing where restaurant_id = '${id}' and status in ('approved', 'modified'))::int as reviewed,
        (select count(*) from published_version where restaurant_id = '${id}')::int as versions`);
      expect(c).toEqual({ dishes: 51, drafts: 0, wines: 19, reviewed: 102, versions: 1 });
      const [owner] = await query(url, `select u.password_hash, u.name, m.role, m.status from membership m join app_user u on u.id = m.user_id where m.restaurant_id = '${id}'`);
      expect(owner).toMatchObject({ role: 'owner', status: 'active', name: 'Il Padrino' });
      expect(await verifyPassword(PASSWORD, String(owner.password_hash))).toBe(true);
      const text = out.join('\n');
      expect(text).toMatch(/^1\/5 .*created/m);
      expect(text).toMatch(/^5\/5 Published version 1/m);
      // never the e-mail, the password or the database address
      for (const secret of [OWNER_EMAIL, PASSWORD, url]) expect(text).not.toContain(secret);
      expect(text).toContain('o***@example.com');
    });

    it('changes nothing when run again, and needs no password for the existing owner', async () => {
      const before = await digest(url);
      expect(await run([], { DATABASE_URL: url, DEMO_OWNER_EMAIL: OWNER_EMAIL }, deps(url))).toBe(0);
      expect(err).toEqual([]);
      expect(await digest(url)).toEqual(before);
      const text = out.join('\n');
      expect(text).toContain('already the owner');
      expect(text).toContain('menu.csv: all 51 rows already imported, skipped');
      expect(text).toContain('wines.csv: all 19 rows already imported, skipped');
      expect(text).toContain('0 added, 0 approved, 0 updated, 102 unchanged');
      expect(text).toContain('5/5 Nothing to publish: version 1 is current');
    });
  });

  describe('next to the seeded Halka demo restaurant', () => {
    it('leaves every Halka row and Halka account exactly as it was', async () => {
      const url = await migrated('demo_il_padrino_next_to_halka');
      const orm = await open(url);
      try { await new DemoSeeder().run(orm.em.fork()); } finally { await orm.close(true); }
      const halka = String((await query(url, `select id from restaurant where slug = 'halka'`))[0].id);
      const scoped = (await query(url, `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'restaurant_id' order by table_name`)).map((r) => String(r.table_name));
      const halkaState = async () => {
        const out: Record<string, unknown> = {};
        for (const t of scoped) out[t] = (await query(url, `select count(*) || ':' || coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), '') as d from "${t}" x where restaurant_id = '${halka}'`))[0].d;
        out.restaurant = await query(url, `select md5(x::text) as d from restaurant x where id = '${halka}'`);
        out.users = await query(url, `select md5(u::text) as d from app_user u where id in (select user_id from membership where restaurant_id = '${halka}') order by 1`);
        return out;
      };
      const before = await halkaState();
      expect(scoped.length).toBeGreaterThan(5);
      expect(await run([], { DATABASE_URL: url }, deps(url))).toBe(0);
      expect(out.join('\n')).toMatch(/^5\/5 Published version 1/m);
      expect(await halkaState()).toEqual(before);
    });
  });

  describe('without the owner variables (demo owner, public password)', () => {
    let url: string;
    beforeAll(async () => { url = await migrated('demo_il_padrino_demo_owner'); });

    it('uses the demo account with the public demo password, says so, and is idempotent', async () => {
      expect(await run([], { DATABASE_URL: url }, deps(url))).toBe(0);
      expect(err).toEqual([]);
      const [owner] = await query(url, `select u.email, u.name, u.password_hash, m.role from membership m join app_user u on u.id = m.user_id join restaurant r on r.id = m.restaurant_id where r.slug = 'il-padrino'`);
      expect(owner).toMatchObject({ email: DEMO_OWNER.email, name: DEMO_OWNER.name, role: 'owner' });
      expect(await verifyPassword(DEMO_PASSWORD, String(owner.password_hash))).toBe(true);
      const text = out.join('\n');
      expect(text).toContain('PUBLIC demo password');
      expect(text).not.toContain(DEMO_PASSWORD);
      expect((await query(url, `select count(*)::int as n from published_version`))[0].n).toBe(1);

      const before = await digest(url);
      out = [];
      expect(await run([], { DATABASE_URL: url }, deps(url))).toBe(0);
      expect(await digest(url)).toEqual(before);
    });

    it('adds a private owner to the existing restaurant without creating another one', async () => {
      expect(await run([], { DATABASE_URL: url, DEMO_OWNER_EMAIL: OWNER_EMAIL, USER_PASSWORD: PASSWORD }, deps(url))).toBe(0);
      expect(out.join('\n')).toContain('already there; owner: account o***@example.com, account created, owner');
      const owners = await query(url, `select u.email from membership m join app_user u on u.id = m.user_id where m.role = 'owner' order by u.email`);
      expect(owners.map((o) => o.email)).toEqual([OWNER_EMAIL, DEMO_OWNER.email]);
      expect((await query(url, `select count(*)::int as n from restaurant`))[0].n).toBe(1);
      expect((await query(url, `select count(*)::int as n from published_version`))[0].n).toBe(1);
    });

    it('refuses the demo owner once the restaurant has a private owner: exit 1, no table changed', async () => {
      const before = await digest(url);
      expect(await run([], { DATABASE_URL: url }, deps(url))).toBe(1);
      expect(err.join('\n')).toContain('already has a private owner');
      expect(await digest(url)).toEqual(before);
    });

    it('refuses before writing when migrations are pending', async () => {
      const fresh = await createDatabase(baseUrl, 'demo_il_padrino_unmigrated');
      expect(await run([], { DATABASE_URL: fresh }, deps(fresh))).toBe(1);
      expect(err.join('\n')).toContain('Pending migrations');
      expect(await query(fresh, `select to_regclass('restaurant') as t`)).toEqual([{ t: null }]);
    });
  });
});
