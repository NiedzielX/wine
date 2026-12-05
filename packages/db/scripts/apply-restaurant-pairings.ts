/**
 * Applies a sommelier's pairing list to a restaurant, as one of its owners, managers or sommeliers (no password needed:
 * the operator has the database). Pairs end up approved; guests see them after the next publish.
 *
 *   npm run restaurant:pairings -- --slug il-padrino --file .ai/specs/research/2026-12-04-il-padrino/sommelier-pairs.csv --actor-email <owner e-mail>
 *
 * Needs DATABASE_URL. Run it after the menu and the wine list are imported. Safe to run again.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MikroORM } from '@mikro-orm/postgresql';
import { announceDbTarget } from '../src/db-target';
import { run } from './restaurant-pairings';

const rootDir = fileURLToPath(new URL('../../../', import.meta.url));
const rootEnv = resolve(rootDir, '.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
announceDbTarget({ command: 'restaurant:pairings' });

run(process.argv.slice(2), {
  openOrm: async () => MikroORM.init((await import('../src/mikro-orm.config')).default),
  // a relative path is read from the directory the operator ran npm in (npm sets INIT_CWD), else the repository root
  readFile: (path) => readFileSync(resolve(process.env.INIT_CWD ?? rootDir, path), 'utf8')
}).then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(`Error: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; }
);
