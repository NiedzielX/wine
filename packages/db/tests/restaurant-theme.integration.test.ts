import { MikroORM } from '@mikro-orm/postgresql';
import { Migrator } from '@mikro-orm/migrations';
import { createDatabase } from '@wine-match/testkit';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, inject, vi } from 'vitest';
import { run } from '../scripts/restaurant-theme';
import { ormConfig } from '../src/config';
import { DemoSeeder } from '../src/seeders/DemoSeeder';

// spec 2026-12-04-il-padrino-tenant, R4 / R6 / AC6: restaurant:theme on PostgreSQL
const baseUrl = inject('databaseUrl');
const migrationsPath = fileURLToPath(new URL('../src/migrations', import.meta.url));
const open = (url: string) => MikroORM.init(ormConfig({ clientUrl: url, extensions: [Migrator], migrations: { path: migrationsPath, transactional: true, allOrNothing: true, snapshot: false } }));
const THEME = ['--accent', 'dusty-blue', '--header', 'graphite', '--heading-font', 'serif-italic'];

describe('restaurant:theme on PostgreSQL', () => {
  let url: string;
  let err: string[];
  beforeAll(async () => {
    url = await createDatabase(baseUrl, 'restaurant_theme');
    const orm = await open(url);
    try { await orm.migrator.up(); await new DemoSeeder().run(orm.em.fork()); } finally { await orm.close(true); }
  });
  beforeEach(() => {
    err = [];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation((...a) => { err.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  /** The whole restaurant table, row by row: what a refused command must leave as it was. */
  const table = async () => {
    const orm = await open(url);
    try { return await orm.em.getConnection().execute(`select id, slug, settings::text as settings, updated_at from restaurant order by id`); } finally { await orm.close(true); }
  };
  const settings = async () => JSON.parse(String((await table()).find((r: Record<string, unknown>) => r.slug === 'halka')!.settings)) as Record<string, unknown>;

  it('sets the theme with the demo date and keeps the other settings', async () => {
    expect(await run(['--slug', 'halka', ...THEME, '--demo-since', '2026-12-04'], { openOrm: () => open(url) })).toBe(0);
    expect(await settings()).toEqual({ showUnreviewed: true, showScores: true, theme: { accent: 'dusty-blue', header: 'graphite', headingFont: 'serif-italic', demoSince: '2026-12-04' } });
  });

  it('turns the demo mark off by setting the theme without the date', async () => {
    expect(await run(['--slug', 'halka', ...THEME], { openOrm: () => open(url) })).toBe(0);
    expect((await settings()).theme).toEqual({ accent: 'dusty-blue', header: 'graphite', headingFont: 'serif-italic' });
  });

  it('refuses an unknown slug and a colour outside the list: exit 1, the table unchanged', async () => {
    const before = await table();
    expect(await run(['--slug', 'no-such-place', ...THEME], { openOrm: () => open(url) })).toBe(1);
    expect(err.join('\n')).toContain('no-such-place');
    expect(await run(['--slug', 'halka', '--accent', '#6c9bae', '--header', 'graphite', '--heading-font', 'default'], { openOrm: () => open(url) })).toBe(1);
    expect(await table()).toEqual(before);
  });

  it('--clear removes the theme and nothing else', async () => {
    expect(await run(['--slug', 'halka', '--clear'], { openOrm: () => open(url) })).toBe(0);
    expect(await settings()).toEqual({ showUnreviewed: true, showScores: true });
  });
});
