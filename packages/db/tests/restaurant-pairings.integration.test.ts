import { MikroORM } from '@mikro-orm/postgresql';
import { Migrator } from '@mikro-orm/migrations';
import { createDatabase } from '@wine-match/testkit';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, inject, vi } from 'vitest';
import { run } from '../scripts/restaurant-pairings';
import { ormConfig } from '../src/config';
import { DemoSeeder } from '../src/seeders/DemoSeeder';

// restaurant:pairings on PostgreSQL (Halka demo data): pairs approved through SommelierService under a real account,
// with the decision trail; a refused run leaves the pairing and decision tables exactly as they were
const baseUrl = inject('databaseUrl');
const migrationsPath = fileURLToPath(new URL('../src/migrations', import.meta.url));
const open = (url: string) => MikroORM.init(ormConfig({ clientUrl: url, extensions: [Migrator], migrations: { path: migrationsPath, transactional: true, allOrNothing: true, snapshot: false } }));
const CSV = 'dish,wine,role,comment,comment_pl\nDuck breast,Solaris,alternative,Fresh and light.,Świeże i lekkie.\nGoose pierogi,Sancerre,primary,Crisp with goose fat.,Rześkie do gęsiego tłuszczu.\n';
const ARGS = ['--slug', 'halka', '--file', 'pairs.csv'];

describe('restaurant:pairings on PostgreSQL', () => {
  let url: string;
  let err: string[];
  let out: string[];
  beforeAll(async () => {
    url = await createDatabase(baseUrl, 'restaurant_pairings');
    const orm = await open(url);
    try { await orm.migrator.up(); await new DemoSeeder().run(orm.em.fork()); } finally { await orm.close(true); }
  });
  beforeEach(() => {
    err = []; out = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
    vi.spyOn(console, 'error').mockImplementation((...a) => { err.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  const query = async (sql: string) => {
    const orm = await open(url);
    try { return await orm.em.getConnection().execute(sql); } finally { await orm.close(true); }
  };
  /** Both tables a pairing command writes, row by row. */
  const tables = async () => ({
    pairing: await query(`select id, dish_id, wine_id, status, role, rank, comment, comment_translations::text as tr, source, version, updated_by from pairing order by id`),
    decisions: await query(`select id, pairing_id, action, actor from sommelier_decision order by id`)
  });
  const pair = async (dish: string, wine: string) => (await query(
    `select p.status, p.role, p.comment, p.comment_translations->>'pl' as pl, p.updated_by from pairing p join dish d on d.id = p.dish_id join wine w on w.id = p.wine_id where d.name = '${dish}' and w.name = '${wine}'`
  ))[0];

  it('refuses an account that cannot decide on pairings and an unknown dish: exit 1, both tables unchanged', async () => {
    const before = await tables();
    expect(await run([...ARGS, '--actor-email', 'kelner@halka.pl'], { openOrm: () => open(url), readFile: () => CSV })).toBe(1);
    expect(err.join('\n')).toContain('is not an active owner, manager or sommelier');
    expect(await run([...ARGS, '--actor-email', 'nobody@halka.pl'], { openOrm: () => open(url), readFile: () => CSV })).toBe(1);
    expect(await run([...ARGS, '--actor-email', 'marta@halka.pl'], { openOrm: () => open(url), readFile: () => `${CSV}Pizza,Solaris,best_value,,\n` })).toBe(1);
    expect(err.join('\n')).toContain('no dish is called "Pizza"');
    expect(await tables()).toEqual(before);
  });

  it('approves the pairs as the sommelier, with both notes and a decision trail', async () => {
    const decisionsBefore = (await tables()).decisions.length;
    expect(await run([...ARGS, '--actor-email', 'MARTA@halka.pl'], { openOrm: () => open(url), readFile: () => CSV })).toBe(0);
    expect(out.join('\n')).toMatch(/as Marta Wierzbicka: \d added, \d approved, 0 updated, 0 unchanged/);
    expect(await pair('Goose pierogi', 'Sancerre')).toEqual({ status: 'modified', role: 'primary', comment: 'Crisp with goose fat.', pl: 'Rześkie do gęsiego tłuszczu.', updated_by: 'Marta Wierzbicka' });
    expect(await pair('Duck breast', 'Solaris')).toMatchObject({ status: 'modified', role: 'alternative', pl: 'Świeże i lekkie.' });
    const decisions = (await tables()).decisions;
    expect(decisions.length).toBeGreaterThan(decisionsBefore);
    expect(decisions.slice(decisionsBefore).every((d: Record<string, unknown>) => d.actor === 'Marta Wierzbicka')).toBe(true);
  });

  it('changes nothing when run again', async () => {
    const before = await tables();
    expect(await run([...ARGS, '--actor-email', 'marta@halka.pl'], { openOrm: () => open(url), readFile: () => CSV })).toBe(0);
    expect(out.join('\n')).toContain('0 added, 0 approved, 0 updated, 2 unchanged');
    expect(await tables()).toEqual(before);
  });
});
