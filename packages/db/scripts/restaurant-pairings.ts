/**
 * Operator command logic: applies a sommelier's pairing list (CSV) to one restaurant, through SommelierService, under the
 * name of a real account of that restaurant (spec 2026-12-04-il-padrino-tenant, AC4; demo restaurants prepared for a pitch).
 * Every pair ends up approved (or "modified" when it has a note), so guests see the sommelier's seal after the next publish.
 * Like restaurant-theme.ts it is kept apart from the thin entry point (apply-restaurant-pairings.ts).
 *
 * CSV columns: dish, wine, role (primary | alternative | best_value), comment (content language), comment_pl (optional).
 * Dishes and wines are matched by name (case and spacing ignored); one unknown or ambiguous name stops the run before any
 * write. Running it again changes nothing that is already as listed (idempotent).
 */
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { MikroORM } from '@mikro-orm/postgresql';
import {
  MAX_COMMENT, SommelierService, normKey, parseCsv,
  type Actor, type Pairing, type PairingRole, type Repositories
} from '@wine-match/core';
import { MembershipEntity, RestaurantEntity } from '../src/entities';
import {
  PgDishRepository, PgPairingRepository, PgPairingWriteRepository, PgRestaurantRepository, PgWineRepository, PgWineWriteRepository
} from '../src/repositories';

export interface PairRow { line: number; dish: string; wine: string; role: PairingRole; comment: string; commentPl: string }

const ROLES: PairingRole[] = ['primary', 'alternative', 'best_value'];
/** Roles that may write pairings (the permission table in core: `pairings.decide`). */
const DECIDING_ROLES = ['owner', 'manager', 'sommelier'];

const USAGE = 'Usage: npm run restaurant:pairings -- --slug <slug> --file <pairs.csv> --actor-email <email of an owner, manager or sommelier>';

/** Reads the CSV; returns every problem at once (nothing here touches the database). */
export function parsePairs(text: string): { rows: PairRow[]; errors: string[] } {
  const table = parseCsv(text.replace(/^﻿/, ''));
  const errors: string[] = [];
  if (table.length === 0) return { rows: [], errors: ['The file is empty.'] };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  for (const need of ['dish', 'wine', 'role']) if (col(need) < 0) errors.push(`Missing column "${need}".`);
  if (errors.length) return { rows: [], errors };
  const rows: PairRow[] = [];
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const get = (name: string) => (col(name) >= 0 ? (cells[col(name)] ?? '').trim() : '');
    const row = { line, dish: get('dish'), wine: get('wine'), role: get('role').toLowerCase() as PairingRole, comment: get('comment'), commentPl: get('comment_pl') };
    if (!row.dish || !row.wine) errors.push(`Line ${line}: dish and wine are required.`);
    if (!ROLES.includes(row.role)) errors.push(`Line ${line}: role must be primary, alternative or best_value.`);
    if (row.comment.length > MAX_COMMENT || row.commentPl.length > MAX_COMMENT) errors.push(`Line ${line}: a note can have at most ${MAX_COMMENT} characters.`);
    rows.push(row);
  });
  const pairs = new Set<string>();
  const primaries = new Map<string, number>();
  for (const r of rows) {
    const key = `${normKey(r.dish)}|${normKey(r.wine)}`;
    if (pairs.has(key)) errors.push(`Line ${r.line}: ${r.dish} + ${r.wine} is listed twice.`);
    pairs.add(key);
    if (r.role === 'primary') primaries.set(normKey(r.dish), (primaries.get(normKey(r.dish)) ?? 0) + 1);
  }
  for (const [dish, n] of primaries) if (n > 1) errors.push(`More than one primary wine for "${dish}".`);
  if (rows.length === 0) errors.push('The file has no pairs.');
  return { rows, errors };
}

export type ApplyDeps = Pick<Repositories, 'restaurantRepository' | 'dishRepository' | 'wineRepository' | 'pairingRepository'> & {
  sommelierService: SommelierService;
};

export interface ApplySummary { added: number; approved: number; updated: number; unchanged: number }

const sameNote = (p: Pairing, r: PairRow) =>
  (p.comment ?? '') === r.comment && (p.commentTranslations?.pl ?? '') === r.commentPl;

/**
 * Resolves every row first (nothing is written when one name is unknown), then per row: a pair the sommelier has not
 * reviewed yet is added or approved with its role and note; a reviewed one gets the listed role and note when they differ.
 * Primary wines are applied first, so an alternative never takes the place of the dish's primary.
 */
export async function applyPairs(slug: string, rows: PairRow[], actor: Actor, deps: ApplyDeps): Promise<{ summary: ApplySummary | null; errors: string[] }> {
  const restaurant = await deps.restaurantRepository.findBySlug(slug);
  if (!restaurant) return { summary: null, errors: [`No restaurant with slug "${slug}". Nothing was saved.`] };
  const byName = <T extends { id: string; name: string }>(items: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of items) m.set(normKey(x.name), [...(m.get(normKey(x.name)) ?? []), x]);
    return m;
  };
  const dishes = byName(await deps.dishRepository.listByRestaurant(restaurant.id));
  const wines = byName(await deps.wineRepository.listByRestaurant(restaurant.id));
  const errors: string[] = [];
  const resolved = rows.map((r) => {
    const d = dishes.get(normKey(r.dish)) ?? [];
    const w = wines.get(normKey(r.wine)) ?? [];
    if (d.length !== 1) errors.push(`Line ${r.line}: ${d.length ? 'several dishes are' : 'no dish is'} called "${r.dish}".`);
    if (w.length !== 1) errors.push(`Line ${r.line}: ${w.length ? 'several wines are' : 'no wine is'} called "${r.wine}".`);
    else if (!w[0].active) errors.push(`Line ${r.line}: "${r.wine}" is hidden from guests; show it on the wine list first.`);
    return { row: r, dishId: d[0]?.id, wineId: w[0]?.id };
  });
  if (errors.length) return { summary: null, errors: [...errors, 'Nothing was saved.'] };

  const summary: ApplySummary = { added: 0, approved: 0, updated: 0, unchanged: 0 };
  const order = [...resolved].sort((a, b) => Number(b.row.role === 'primary') - Number(a.row.role === 'primary') || a.row.line - b.row.line);
  const s = deps.sommelierService;
  const current = async (dishId: string, wineId: string) =>
    (await deps.pairingRepository.listByDish(restaurant.id, dishId)).find((p) => p.wineId === wineId);
  for (const { row, dishId, wineId } of order) {
    let p = await current(dishId!, wineId!);
    const reviewed = p && (p.status === 'approved' || p.status === 'modified');
    if (p?.status === 'rejected') { await s.restore(slug, p.id, actor, p.version); p = await current(dishId!, wineId!); }
    if (!reviewed) {
      const existed = Boolean(p);
      await s.addManual(slug, { dishId: dishId!, wineId: wineId!, role: row.role, comment: row.comment }, actor);
      p = await current(dishId!, wineId!);
      if (p && !sameNote(p, row)) await s.setNote(slug, p.id, { comment: row.comment, translations: row.commentPl ? { pl: row.commentPl } : {} }, actor, p.version);
      if (existed) summary.approved++; else summary.added++;
      continue;
    }
    let changed = false;
    if (p!.role !== row.role) { await s.setRole(slug, p!.id, row.role, actor, p!.version); changed = true; p = await current(dishId!, wineId!); }
    if (!sameNote(p!, row)) { await s.setNote(slug, p!.id, { comment: row.comment, translations: row.commentPl ? { pl: row.commentPl } : {} }, actor, p!.version); changed = true; }
    if (changed) summary.updated++; else summary.unchanged++;
  }
  return { summary, errors: [] };
}

export interface PairingsDeps {
  openOrm: () => Promise<MikroORM>;
  readFile: (path: string) => string;
}

export function parseInput(argv: string[]): { input: { slug: string; file: string; actorEmail: string } | null; errors: string[] } {
  let values: Record<string, string | boolean | undefined>;
  try {
    values = parseArgs({ args: argv, options: { slug: { type: 'string' }, file: { type: 'string' }, 'actor-email': { type: 'string' } }, strict: true, allowPositionals: false }).values;
  } catch (e) {
    return { input: null, errors: [`${e instanceof Error ? e.message : String(e)}\n${USAGE}`] };
  }
  const str = (k: string) => (typeof values[k] === 'string' ? (values[k] as string).trim() : '');
  const input = { slug: str('slug'), file: str('file'), actorEmail: str('actor-email').toLowerCase() };
  const errors = [
    ...(input.slug ? [] : ['--slug is required.']),
    ...(input.file ? [] : ['--file is required.']),
    ...(input.actorEmail ? [] : ['--actor-email is required.'])
  ];
  return { input: errors.length ? null : input, errors: errors.length ? [...errors, USAGE] : [] };
}

export async function run(argv: string[], deps: PairingsDeps): Promise<number> {
  const { input, errors } = parseInput(argv);
  if (!input) {
    for (const m of errors) console.error(`Error: ${m}`);
    return 1;
  }
  let text: string;
  try {
    text = deps.readFile(input.file);
  } catch (e) {
    console.error(`Error: cannot read ${input.file}: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  const parsed = parsePairs(text);
  if (parsed.errors.length) {
    for (const m of parsed.errors) console.error(`Error: ${m}`);
    console.error('Nothing was saved.');
    return 1;
  }
  let orm: MikroORM | undefined;
  try {
    orm = await deps.openOrm();
    const em = orm.em.fork();
    const restaurant = await em.findOne(RestaurantEntity, { slug: input.slug });
    if (!restaurant) {
      console.error(`Error: no restaurant with slug "${input.slug}". Nothing was saved.`);
      return 1;
    }
    const membership = await em.findOne(MembershipEntity, { restaurant, user: { email: input.actorEmail }, status: 'active' }, { populate: ['user'] });
    if (!membership || !DECIDING_ROLES.includes(membership.role)) {
      console.error(`Error: ${input.actorEmail} is not an active owner, manager or sommelier of "${input.slug}". Nothing was saved.`);
      return 1;
    }
    const actor: Actor = { id: membership.user.id, name: membership.user.name };
    const repos = {
      restaurantRepository: new PgRestaurantRepository({ em }), dishRepository: new PgDishRepository({ em }), wineRepository: new PgWineRepository({ em }),
      pairingRepository: new PgPairingRepository({ em }), pairingWriteRepository: new PgPairingWriteRepository({ em }), wineWriteRepository: new PgWineWriteRepository({ em })
    };
    const sommelierService = new SommelierService({ ...repos, clock: { now: () => new Date() }, idGenerator: { uuid: () => randomUUID() } });
    const { summary, errors: applyErrors } = await applyPairs(input.slug, parsed.rows, actor, { ...repos, sommelierService });
    if (!summary) {
      for (const m of applyErrors) console.error(`Error: ${m}`);
      return 1;
    }
    console.log(`Pairings of "${input.slug}" as ${actor.name}: ${summary.added} added, ${summary.approved} approved, ${summary.updated} updated, ${summary.unchanged} unchanged.`);
    console.log('Guests see them after the next publish (panel: Publish).');
    return 0;
  } catch (e) {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    await orm?.close(true);
  }
}
