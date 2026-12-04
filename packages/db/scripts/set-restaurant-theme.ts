/**
 * Sets or clears the guest-page theme and the demo mark of a restaurant (spec 2026-12-04-il-padrino-tenant, R4/R6).
 *
 *   npm run restaurant:theme -- --slug il-padrino --accent dusty-blue --header graphite --heading-font serif-italic --demo-since 2026-12-04
 *   npm run restaurant:theme -- --slug il-padrino --accent dusty-blue --header graphite --heading-font serif-italic   # demo mark off
 *   npm run restaurant:theme -- --slug il-padrino --clear                                                             # Wine Match look
 *
 * Needs DATABASE_URL. Takes effect on the next guest page view (live settings, no publish needed).
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MikroORM } from '@mikro-orm/postgresql';
import { announceDbTarget } from '../src/db-target';
import { run } from './restaurant-theme';

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
announceDbTarget({ command: 'restaurant:theme' });

run(process.argv.slice(2), {
  openOrm: async () => MikroORM.init((await import('../src/mikro-orm.config')).default)
}).then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(`Error: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; }
);
