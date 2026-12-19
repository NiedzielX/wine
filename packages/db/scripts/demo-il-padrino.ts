/**
 * Operator command logic: puts the Il Padrino demo restaurant live in one idempotent run (spec 2026-12-04-il-padrino-tenant).
 * Steps: (1) the restaurant and its owner (restaurant-bootstrap.ts), (2) the guest-page theme (restaurant-theme.ts),
 * (3) the menu and the wine list through core's ImportService, the path the panel's import uses, (4) the sommelier's pairs
 * (restaurant-pairings.ts), (5) a publish through PublishService, only when something is unpublished.
 * A second run changes nothing and exits 0. Like the other operator commands it is kept apart from its thin entry point
 * (run-demo-il-padrino.ts): `run` takes the arguments, the environment and the dependencies that touch the outside world.
 *
 * The owner: DEMO_OWNER_EMAIL (+ USER_PASSWORD when the account does not exist yet) makes a private account the owner.
 * With neither set, the owner is the demo account below with the PUBLIC demo password of the Halka demo accounts:
 * acceptable on a throwaway demo database only. DATABASE_URL, passwords and the owner's e-mail are never printed.
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import type { EntityManager, MikroORM } from '@mikro-orm/postgresql';
import {
  DEMO_PASSWORD, ImportService, MIN_PASSWORD_LENGTH, PublishService, SommelierService, buildRows, mapTable,
  type Actor, type ImportFileParser, type ImportKind, type RestaurantTheme
} from '@wine-match/core';
import { MembershipEntity, RestaurantEntity } from '../src/entities';
import {
  PgDishRepository, PgPairingRepository, PgPairingWriteRepository, PgPicksRepository, PgPublishRepository, PgRecommendationCodeRepository,
  PgRestaurantRepository, PgRestaurantWriteRepository, PgSalesRepository, PgWineRepository, PgWineWriteRepository
} from '../src/repositories';
import { PgImportRepository } from '../src/repositories/import';
import { assertDemoOwnerAllowed } from '../src/seeders/seed-guard';
import { createRestaurant, ensureOwner, pendingMigrations } from './restaurant-bootstrap';
import { applyPairs, parsePairs } from './restaurant-pairings';
import { applyTheme } from './restaurant-theme';

export const SLUG = 'il-padrino';
export const RESTAURANT = { name: 'Il Padrino', slug: SLUG, address: 'ul. Wrocławska 21', city: 'Poznań', wineDirector: 'Il Padrino' };
export const THEME: RestaurantTheme = { accent: 'dusty-blue', header: 'graphite', headingFont: 'serif-italic', demoSince: '2026-12-04' };
/** Relative to the repository root. */
export const DATA_DIR = '.ai/specs/research/2026-12-04-il-padrino';
export const FILES = { menu: 'menu.csv', wines: 'wines.csv', pairs: 'sommelier-pairs.csv' } as const;
/** Used only when DEMO_OWNER_EMAIL and USER_PASSWORD are both unset; its password is the public DEMO_PASSWORD. */
export const DEMO_OWNER = { email: 'wlasciciel@il-padrino.demo', name: 'Właściciel Il Padrino (demo)' };
const DEFAULT_OWNER_NAME = 'Il Padrino';

export type DataFile = (typeof FILES)[keyof typeof FILES];

export interface DemoDeps {
  /** Opens an ORM that has the Migrator extension; called only after the input and the data files are valid. */
  openOrm: () => Promise<MikroORM>;
  /** Reads one of the data files from DATA_DIR. */
  readFile: (name: DataFile) => Uint8Array;
  importFileParser: ImportFileParser;
}

export interface Owner { email: string; name: string; password: string; demo: boolean }

const USAGE = 'Usage: [DEMO_OWNER_EMAIL=… [USER_PASSWORD=…]] npm run demo:il-padrino   (no arguments; needs DATABASE_URL)';
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

/** `a***@example.com`: enough to recognise the account in a log, not enough to read it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at > 0 ? `${email[0]}***${email.slice(at)}` : '***';
}

/** Validates the arguments and the environment; returns every problem at once (nothing here touches the database). */
export function parseInput(argv: string[], env: NodeJS.ProcessEnv, warn?: (message: string) => void): { owner: Owner | null; errors: string[] } {
  const errors: string[] = [];
  try {
    parseArgs({ args: argv, options: {}, strict: true, allowPositionals: false });
  } catch (e) {
    errors.push(`${e instanceof Error ? e.message : String(e)}\n${USAGE}`);
  }
  if (!env.DATABASE_URL) errors.push('DATABASE_URL is not set.');
  const email = (env.DEMO_OWNER_EMAIL ?? '').trim().toLowerCase();
  const password = env.USER_PASSWORD ?? '';
  let owner: Owner | null = null;
  if (!email && !password) {
    // the seeder's environment rule: no public-password account in a protected environment without ALLOW_DEMO_DATA=true
    try {
      assertDemoOwnerAllowed(env, warn);
      owner = { ...DEMO_OWNER, password: DEMO_PASSWORD, demo: true };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  } else if (!email) {
    errors.push('USER_PASSWORD is set but DEMO_OWNER_EMAIL is not: set both (private owner) or neither (demo owner).');
  } else if (!EMAIL_PATTERN.test(email)) {
    errors.push('DEMO_OWNER_EMAIL must be a valid e-mail address.');
  } else if (password && password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`USER_PASSWORD must have at least ${MIN_PASSWORD_LENGTH} characters.`);
  } else {
    owner = { email, name: (env.DEMO_OWNER_NAME ?? '').trim() || DEFAULT_OWNER_NAME, password, demo: false };
  }
  return { owner: errors.length ? null : owner, errors };
}

/** Every repository and service of one step, on one fork of the identity map (the wiring of packages/app/src/server/container.ts). */
function services(em: EntityManager, importFileParser: ImportFileParser) {
  const repos = {
    restaurantRepository: new PgRestaurantRepository({ em }), dishRepository: new PgDishRepository({ em }), wineRepository: new PgWineRepository({ em }),
    pairingRepository: new PgPairingRepository({ em }), pairingWriteRepository: new PgPairingWriteRepository({ em }), wineWriteRepository: new PgWineWriteRepository({ em }),
    restaurantWriteRepository: new PgRestaurantWriteRepository({ em }), publishRepository: new PgPublishRepository({ em }), picksRepository: new PgPicksRepository({ em }),
    salesRepository: new PgSalesRepository({ em }), recommendationCodeRepository: new PgRecommendationCodeRepository({ em }), importRepository: new PgImportRepository({ em })
  };
  const runtime = { clock: { now: () => new Date() }, idGenerator: { uuid: () => randomUUID() } };
  return {
    ...repos,
    importService: new ImportService({ ...repos, importFileParser, ...runtime }),
    sommelierService: new SommelierService({ ...repos, ...runtime }),
    publishService: new PublishService({ ...repos, ...runtime })
  };
}

class StepError extends Error {}

/** Step 3 for one file: imports the rows that are not in the restaurant yet; a file that is already all there is skipped. */
async function importFile(orm: MikroORM, deps: DemoDeps, kind: Exclude<ImportKind, 'sales'>, name: DataFile, bytes: Uint8Array, actor: Actor): Promise<string> {
  const s = services(orm.em.fork(), deps.importFileParser);
  const restaurant = await s.restaurantRepository.findBySlug(SLUG);
  if (!restaurant) throw new StepError(`no restaurant with slug "${SLUG}".`);
  // the same reading as ImportService.upload, without storing a preview, so that a re-run leaves no import job behind
  const parsed = await deps.importFileParser.parse({ name, bytes });
  if (parsed.parser === 'pdf-text') throw new StepError(`${name} is not a table.`);
  const { records } = mapTable(kind, parsed.rows);
  const [dishes, wines] = await Promise.all([s.dishRepository.listByRestaurant(restaurant.id), s.wineRepository.listByRestaurant(restaurant.id)]);
  const rows = buildRows(kind, records, { dishes, wines });
  const broken = rows.filter((r) => r.issues.some((i) => i.level === 'error'));
  if (broken.length) {
    throw new StepError(`${name}: ${broken.length} row(s) with errors (${broken.slice(0, 3).map((r) => `row ${r.rowNumber}: ${r.issues.filter((i) => i.level === 'error').map((i) => i.code).join(', ')}`).join('; ')}). Nothing was imported from it.`);
  }
  const missing = rows.filter((r) => r.action === 'create').length;
  if (missing === 0) return `${name}: all ${rows.length} rows already imported, skipped.`;
  const job = await s.importService.upload(SLUG, kind, { name, bytes }, actor);
  const result = await s.importService.confirm(SLUG, job.id, actor);
  return `${name}: ${result.created} imported, ${rows.length - missing} already there, ${result.suggestions} engine suggestions prepared.`;
}

/** Never lets a secret or the owner's address reach the output, whatever a driver or a message put into it. */
function scrub(message: string, env: NodeJS.ProcessEnv, owner: Owner | null): string {
  let out = message;
  for (const secret of [env.USER_PASSWORD, env.DATABASE_URL, owner?.password]) if (secret) out = out.split(secret).join('[redacted]');
  if (owner && !owner.demo) out = out.split(owner.email).join(maskEmail(owner.email));
  return out;
}

/** Returns the process exit code: 0 on success (also when nothing had to change), 1 on every error. */
export async function run(argv: string[], env: NodeJS.ProcessEnv, deps: DemoDeps): Promise<number> {
  const { owner, errors } = parseInput(argv, env);
  if (!owner) {
    for (const message of errors) console.error(`Error: ${scrub(message, env, null)}`);
    return 1;
  }
  const say = (line: string) => console.log(scrub(line, env, owner));
  let files: Record<DataFile, Uint8Array>;
  try {
    files = { [FILES.menu]: deps.readFile(FILES.menu), [FILES.wines]: deps.readFile(FILES.wines), [FILES.pairs]: deps.readFile(FILES.pairs) } as Record<DataFile, Uint8Array>;
  } catch (e) {
    console.error(`Error: cannot read the data files in ${DATA_DIR}: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  const pairs = parsePairs(new TextDecoder().decode(files[FILES.pairs]));
  if (pairs.errors.length) {
    for (const m of pairs.errors) console.error(`Error: ${FILES.pairs}: ${m}`);
    console.error('Nothing was saved.');
    return 1;
  }
  const who = owner.demo ? `demo account ${owner.email} (PUBLIC demo password, demo database only)` : `account ${maskEmail(owner.email)}`;
  let orm: MikroORM | undefined;
  try {
    orm = await deps.openOrm();
    if (await pendingMigrations(orm)) {
      console.error('Error: Pending migrations: run npm run db:migrate first.');
      return 1;
    }

    // 1. restaurant and owner
    const exists = await orm.em.fork().count(RestaurantEntity, { slug: SLUG }) > 0;
    if (exists && owner.demo) {
      // once the restaurant has a private owner, the public-password account must not be (re)used as its owner
      const owners = await orm.em.fork().find(MembershipEntity, { restaurant: { slug: SLUG }, role: 'owner', status: 'active' }, { populate: ['user'] });
      if (owners.some((m) => !m.user.email.endsWith('.demo'))) {
        throw new StepError(`"${SLUG}" already has a private owner, so the demo owner (public password) is not used. Set DEMO_OWNER_EMAIL (and USER_PASSWORD if the account is new) to run as a private owner. Nothing was saved.`);
      }
    }
    const ownerInput = { ownerEmail: owner.email, ownerName: owner.name };
    const outcome = exists
      ? await ensureOwner(orm, SLUG, ownerInput, owner.password)
      : await createRestaurant(orm, { ...RESTAURANT, ...ownerInput, allowExistingAccount: true }, owner.password);
    if (!outcome.ok) throw new StepError(outcome.message);
    const ownerState = outcome.accountCreated ? 'account created, owner' : 'membershipCreated' in outcome && !outcome.membershipCreated ? 'already the owner' : 'existing account, added as owner';
    say(`1/5 Restaurant "${RESTAURANT.name}" (${SLUG}): ${exists ? 'already there' : 'created, status onboarding'}; owner: ${who}, ${ownerState}.`);
    if (owner.demo) say(`    The owner is the DEMO account with the PUBLIC demo password of the Halka demo accounts. Set DEMO_OWNER_EMAIL and USER_PASSWORD for a private owner.`);

    // 2. theme
    const theme = await applyTheme(orm.em.fork(), SLUG, THEME);
    say(`2/5 Theme: accent ${THEME.accent}, header ${THEME.header}, headings ${THEME.headingFont}, demo since ${THEME.demoSince}: ${theme === 'changed' ? 'set' : 'already set'}.`);

    const membership = await orm.em.fork().findOne(MembershipEntity, { restaurant: { slug: SLUG }, user: { email: owner.email }, role: 'owner', status: 'active' }, { populate: ['user'] });
    if (!membership) throw new StepError('the owner membership is missing after step 1.');
    const actor: Actor = { id: membership.user.id, name: membership.user.name };

    // 3. menu, then the wine list (pairs need both)
    say(`3/5 Import: ${await importFile(orm, deps, 'menu', FILES.menu, files[FILES.menu], actor)}`);
    say(`    Import: ${await importFile(orm, deps, 'wines', FILES.wines, files[FILES.wines], actor)}`);

    // 4. sommelier pairs, as the owner
    const s4 = services(orm.em.fork(), deps.importFileParser);
    const applied = await applyPairs(SLUG, pairs.rows, actor, s4);
    if (!applied.summary) throw new StepError(applied.errors.join('\n'));
    const p = applied.summary;
    say(`4/5 Sommelier pairs: ${p.added} added, ${p.approved} approved, ${p.updated} updated, ${p.unchanged} unchanged.`);

    // 5. publish, only when something is unpublished
    const s5 = services(orm.em.fork(), deps.importFileParser);
    const preview = await s5.publishService.preview(SLUG);
    if (preview.pendingChanges > 0) {
      const version = await s5.publishService.publish(SLUG, actor, { expectedLatest: preview.lastVersion?.number ?? 0 });
      say(`5/5 Published version ${version.number} (${preview.pendingChanges} changes).`);
    } else {
      say(`5/5 Nothing to publish: version ${preview.lastVersion?.number ?? 0} is current.`);
    }
    say(`Guest page: /r/${SLUG}, panel: /admin/${SLUG} (on your PUBLIC_BASE_URL).`);
    return 0;
  } catch (e) {
    console.error(`Error: ${scrub(e instanceof Error ? e.message : String(e), env, owner)}`);
    if (e instanceof StepError && !e.message.includes('Nothing was saved')) console.error('Steps already done are kept; run the command again after fixing the cause.');
    return 1;
  } finally {
    await orm?.close(true);
  }
}
