/**
 * Operator command logic, read only: the restaurants whose slug the application now reserves for its own routes
 * (`RESERVED_SLUGS` in core; spec 2026-11-04-platform-admin-and-multi-venue, Q9). Run it BEFORE a release with a migration
 * that reserves new slugs (E14 F1: `platform`, `org`): that migration stops when such a restaurant exists, and a stopped
 * migration stops the deployment. A restaurant listed here is renamed on purpose, after talking to it: its printed QR codes
 * carry the slug. Exit code 0 when there is none, 1 when there is (or on an error).
 */
import type { MikroORM } from '@mikro-orm/postgresql';
import { RESERVED_SLUGS } from '@wine-match/core';

export interface CheckDeps {
  openOrm: () => Promise<MikroORM>;
}

export async function run(deps: CheckDeps): Promise<number> {
  let orm: MikroORM | undefined;
  try {
    orm = await deps.openOrm();
    const rows = await orm.em.getConnection().execute<Array<{ slug: string; name: string }>>(
      `select slug, name from restaurant where slug in (${RESERVED_SLUGS.map(() => '?').join(', ')}) order by slug`, [...RESERVED_SLUGS]
    );
    if (rows.length === 0) {
      console.log(`No restaurant uses a reserved slug (${RESERVED_SLUGS.join(', ')}).`);
      return 0;
    }
    for (const r of rows) console.log(`reserved slug in use: ${r.slug} (${r.name})`);
    console.error(`Error: ${rows.length} restaurant(s) use a reserved slug. Rename them before the migration (their QR codes carry the slug: agree it with the restaurant).`);
    return 1;
  } catch (e) {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    await orm?.close(true);
  }
}
