/**
 * Grants or revokes platform staff (spec 2026-11-04-platform-admin-and-multi-venue, Q1, AC7).
 *
 *   npm run platform:grant-staff -- --email filip@example.com
 *   npm run platform:revoke-staff -- --email filip@example.com     # refused for the last staff account
 *
 * Needs DATABASE_URL and the E14 F1 migration. The account must exist (npm run user:create). Takes effect on the next request.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MikroORM } from '@mikro-orm/postgresql';
import { announceDbTarget } from '../src/db-target';
import { run, type StaffMode } from './platform-staff';

const mode = process.argv[2];
if (mode !== 'grant' && mode !== 'revoke') {
  console.error('Error: the first argument must be "grant" or "revoke" (use npm run platform:grant-staff / platform:revoke-staff).');
  process.exit(1);
}
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
announceDbTarget({ command: `platform:${mode}-staff` });

run(mode as StaffMode, process.argv.slice(3), {
  openOrm: async () => MikroORM.init((await import('../src/mikro-orm.config')).default)
}).then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(`Error: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; }
);
