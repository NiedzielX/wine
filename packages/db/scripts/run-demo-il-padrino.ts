/**
 * Puts the Il Padrino demo restaurant live in one run: restaurant and owner, theme, menu and wine list import, sommelier
 * pairs, publish (spec 2026-12-04-il-padrino-tenant). Safe to run again: a second run changes nothing.
 *
 *   DEMO_OWNER_EMAIL=owner@example.com USER_PASSWORD='a long passphrase' npm run demo:il-padrino   # private owner
 *   npm run demo:il-padrino                                                                        # demo owner, PUBLIC password
 *
 * Needs DATABASE_URL and a migrated database (npm run db:migrate). USER_PASSWORD is needed only when the owner's account
 * does not exist yet. Without both variables the owner is a demo account with the public demo password: demo databases only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MikroORM } from '@mikro-orm/postgresql';
import { NodeImportFileParser } from '../src/import';
import { announceDbTarget } from '../src/db-target';
import { DATA_DIR, run } from './demo-il-padrino';

const rootDir = fileURLToPath(new URL('../../../', import.meta.url));
const rootEnv = resolve(rootDir, '.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
announceDbTarget({ command: 'demo:il-padrino' });

run(process.argv.slice(2), process.env, {
  openOrm: async () => MikroORM.init((await import('../src/mikro-orm.config')).default),
  readFile: (name) => readFileSync(resolve(rootDir, DATA_DIR, name)),
  importFileParser: new NodeImportFileParser()
}).then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(`Error: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; }
);
