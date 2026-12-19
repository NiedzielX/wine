/**
 * Lists restaurants whose slug is now reserved for the application's routes (read only). Run before a release that
 * reserves slugs (spec 2026-11-04-platform-admin-and-multi-venue, Q9: `platform`, `org`).
 *
 *   npm run restaurants:check-reserved
 *
 * Needs DATABASE_URL. Exit code 1 when such a restaurant exists.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MikroORM } from '@mikro-orm/postgresql';
import { announceDbTarget } from '../src/db-target';
import { run } from './check-reserved-slugs';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
announceDbTarget({ command: 'restaurants:check-reserved' });

run({ openOrm: async () => MikroORM.init((await import('../src/mikro-orm.config')).default) }).then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(`Error: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; }
);
