import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore, SommelierService, buildDemoDataset, createMemoryRepositories } from '@wine-match/core';
import { applyPairs, parseInput, parsePairs, run, type PairRow } from '../scripts/restaurant-pairings';

// restaurant:pairings without a database: the CSV, the arguments and the plan on the in-memory repositories (Halka demo data)
const ACTOR = { id: '00000000-0000-4000-8000-0000000000aa', name: 'Marta Wierzbicka' };
const CSV = 'dish,wine,role,comment,comment_pl\nDuck breast,Solaris,alternative,Fresh and light.,Świeże i lekkie.\nGoose pierogi,Sancerre,primary,Crisp with goose fat.,Rześkie do gęsiego tłuszczu.\n';

function build() {
  const store = MemoryStore.from(buildDemoDataset({ ids: 'uuid' }));
  const repos = createMemoryRepositories(store);
  let seq = 0;
  const sommelierService = new SommelierService({ ...repos, clock: { now: () => new Date('2026-12-05T10:00:00Z') }, idGenerator: { uuid: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}` } });
  return { repos, deps: { ...repos, sommelierService } };
}

const rows = (text: string): PairRow[] => {
  const p = parsePairs(text);
  expect(p.errors).toEqual([]);
  return p.rows;
};

describe('parsePairs', () => {
  it('reads dish, wine, role and both notes', () => {
    expect(parsePairs(CSV)).toEqual({ errors: [], rows: [
      { line: 2, dish: 'Duck breast', wine: 'Solaris', role: 'alternative', comment: 'Fresh and light.', commentPl: 'Świeże i lekkie.' },
      { line: 3, dish: 'Goose pierogi', wine: 'Sancerre', role: 'primary', comment: 'Crisp with goose fat.', commentPl: 'Rześkie do gęsiego tłuszczu.' }
    ] });
  });

  it.each([
    ['a missing column', 'dish,wine\nA,B\n', 'Missing column "role"'],
    ['an unknown role', 'dish,wine,role\nA,B,favourite\n', 'role must be'],
    ['a note over 140 characters', `dish,wine,role,comment\nA,B,primary,${'x'.repeat(141)}\n`, 'at most 140'],
    ['a pair listed twice', 'dish,wine,role\nA,B,primary\na, b ,alternative\n', 'listed twice'],
    ['two primaries for one dish', 'dish,wine,role\nA,B,primary\nA,C,primary\n', 'More than one primary'],
    ['no pairs', 'dish,wine,role\n', 'no pairs']
  ])('refuses %s', (_label, text, message) => {
    expect(parsePairs(text).errors.join('\n')).toContain(message);
  });

  it('accepts the Il Padrino list: 51 dishes, one primary and one alternative each', () => {
    const file = fileURLToPath(new URL('../../../.ai/specs/research/2026-12-04-il-padrino/sommelier-pairs.csv', import.meta.url));
    const { rows: list, errors } = parsePairs(readFileSync(file, 'utf8'));
    expect(errors).toEqual([]);
    expect(new Set(list.map((r) => r.dish)).size).toBe(51);
    expect(list.filter((r) => r.role === 'primary')).toHaveLength(51);
    expect(list.every((r) => r.comment && r.commentPl)).toBe(true);
  });
});

describe('applyPairs on the in-memory repositories', () => {
  it('adds or approves every pair with its role and both notes, then changes nothing on a second run', async () => {
    const { repos, deps } = build();
    const restaurant = (await repos.restaurantRepository.findBySlug('halka'))!;
    const first = await applyPairs('halka', rows(CSV), ACTOR, deps);
    expect(first.errors).toEqual([]);
    expect(first.summary!.added + first.summary!.approved).toBe(2);
    const dishes = await repos.dishRepository.listByRestaurant(restaurant.id);
    const wines = await repos.wineRepository.listByRestaurant(restaurant.id);
    const id = (list: { id: string; name: string }[], name: string) => list.find((x) => x.name === name)!.id;
    const pierogi = await repos.pairingRepository.listByDish(restaurant.id, id(dishes, 'Goose pierogi'));
    const sancerre = pierogi.find((p) => p.wineId === id(wines, 'Sancerre'))!;
    expect([sancerre.status, sancerre.role, sancerre.comment, sancerre.commentTranslations?.pl, sancerre.updatedBy]).toEqual(['modified', 'primary', 'Crisp with goose fat.', 'Rześkie do gęsiego tłuszczu.', 'Marta Wierzbicka']);
    // the dish keeps a single primary: an earlier one became an alternative
    expect(pierogi.filter((p) => (p.status === 'approved' || p.status === 'modified') && p.role === 'primary')).toHaveLength(1);
    const duck = await repos.pairingRepository.listByDish(restaurant.id, id(dishes, 'Duck breast'));
    expect(duck.find((p) => p.wineId === id(wines, 'Solaris'))).toMatchObject({ status: 'modified', role: 'alternative', comment: 'Fresh and light.' });
    // the signature primary of the duck is untouched
    expect(duck.find((p) => p.role === 'primary')!.comment).toBe('Pinot and sour cherry jus — our signature match.');

    const second = await applyPairs('halka', rows(CSV), ACTOR, deps);
    expect(second.summary).toEqual({ added: 0, approved: 0, updated: 0, unchanged: 2 });
  });

  it('updates the role and note of a pair that is already reviewed', async () => {
    const { deps } = build();
    await applyPairs('halka', rows(CSV), ACTOR, deps);
    const changed = CSV.replace('Fresh and light.', 'Light and fresh.');
    expect((await applyPairs('halka', rows(changed), ACTOR, deps)).summary).toEqual({ added: 0, approved: 0, updated: 1, unchanged: 1 });
  });

  it('restores and approves a pair the sommelier rejected before', async () => {
    const { repos, deps } = build();
    const restaurant = (await repos.restaurantRepository.findBySlug('halka'))!;
    const res = await applyPairs('halka', rows('dish,wine,role\nPike-perch,Langhe Nebbiolo,alternative\n'.replace('Langhe Nebbiolo', (await repos.wineRepository.findById(restaurant.id, (await repos.pairingRepository.listByRestaurant(restaurant.id)).find((p) => p.status === 'rejected')!.wineId))!.name)), ACTOR, deps);
    expect(res.errors).toEqual([]);
    expect((await repos.pairingRepository.listByRestaurant(restaurant.id)).filter((p) => p.status === 'rejected')).toHaveLength(0);
  });

  it('writes nothing when one dish or wine is unknown, and names every problem', async () => {
    const { repos, deps } = build();
    const restaurant = (await repos.restaurantRepository.findBySlug('halka'))!;
    const before = JSON.stringify(await repos.pairingRepository.listByRestaurant(restaurant.id));
    const res = await applyPairs('halka', rows(`${CSV}Pizza,Solaris,primary,,\nDuck breast,Barolo 1961,best_value,,\n`), ACTOR, deps);
    expect(res.summary).toBeNull();
    expect(res.errors.join('\n')).toMatch(/no dish is called "Pizza"[\s\S]*no wine is called "Barolo 1961"[\s\S]*Nothing was saved/);
    expect(JSON.stringify(await repos.pairingRepository.listByRestaurant(restaurant.id))).toBe(before);
  });

  it('refuses an unknown restaurant', async () => {
    const { deps } = build();
    expect((await applyPairs('nowhere', rows(CSV), ACTOR, deps)).errors[0]).toContain('No restaurant with slug "nowhere"');
  });
});

describe('restaurant:pairings arguments', () => {
  let err: string[];
  const openOrm = vi.fn(async () => { throw new Error('the ORM must not be opened for invalid input'); });
  beforeEach(() => {
    err = [];
    openOrm.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation((...a) => { err.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  it('reads slug, file and the actor e-mail (lower case)', () => {
    expect(parseInput(['--slug', 'il-padrino', '--file', 'p.csv', '--actor-email', 'Owner@Example.com']).input).toEqual({ slug: 'il-padrino', file: 'p.csv', actorEmail: 'owner@example.com' });
  });

  it.each([
    ['no actor', ['--slug', 'halka', '--file', 'p.csv']],
    ['an unknown option', ['--slug', 'halka', '--file', 'p.csv', '--actor-email', 'a@b.pl', '--password', 'x']]
  ])('exits 1 on %s and never opens the ORM', async (_label, args) => {
    expect(await run(args, { openOrm, readFile: () => CSV })).toBe(1);
    expect(openOrm).not.toHaveBeenCalled();
  });

  it('exits 1 on a bad file before opening the ORM', async () => {
    expect(await run(['--slug', 'halka', '--file', 'p.csv', '--actor-email', 'a@b.pl'], { openOrm, readFile: () => 'dish,wine\n' })).toBe(1);
    expect(err.join('\n')).toContain('Nothing was saved');
    expect(openOrm).not.toHaveBeenCalled();
  });
});
