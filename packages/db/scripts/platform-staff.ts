/**
 * Operator command logic: grants or revokes platform staff (spec 2026-11-04-platform-admin-and-multi-venue, Q1, AC7).
 * The first administrator must exist before any UI, so the flag is set only here, never from a page. Like
 * restaurant-theme.ts it is kept apart from the thin entry point (platform-staff-cli.ts): `run` takes the mode, the
 * arguments and the dependencies that touch the database, the clock and the id generator.
 *
 * The flag and its audit entry (`platform.staff_granted|staff_revoked`) are written in one transaction by
 * `PgPlatformWriteRepository.setStaff`, which also refuses to revoke the last staff account (under a lock).
 */
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { MikroORM } from '@mikro-orm/postgresql';
import type { AuditEntry } from '@wine-match/core';
import { UserEntity } from '../src/entities';
import { PgPlatformWriteRepository } from '../src/repositories/platform';

export type StaffMode = 'grant' | 'revoke';

export interface StaffDeps {
  openOrm: () => Promise<MikroORM>;
  now?: () => Date;
  uuid?: () => string;
}

/** Who stands behind an operator command in the trail: no account, so no user id. */
export const OPERATOR_ACTOR = 'Operator (command line)';

const usage = (mode: StaffMode) => `Usage: npm run platform:${mode}-staff -- --email <e-mail of an existing account>`;

/** Validates the arguments (nothing here touches the database). The address is normalised like every login. */
export function parseInput(mode: StaffMode, argv: string[]): { email: string | null; errors: string[] } {
  let values: { email?: string };
  try {
    values = parseArgs({ args: argv, options: { email: { type: 'string' } }, strict: true, allowPositionals: false }).values;
  } catch (e) {
    return { email: null, errors: [`${e instanceof Error ? e.message : String(e)}\n${usage(mode)}`] };
  }
  const email = (values.email ?? '').trim().toLowerCase();
  if (!email) return { email: null, errors: [`--email is required.\n${usage(mode)}`] };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { email: null, errors: ['--email is not a valid e-mail address.'] };
  return { email, errors: [] };
}

export async function run(mode: StaffMode, argv: string[], deps: StaffDeps): Promise<number> {
  const { email, errors } = parseInput(mode, argv);
  if (!email) {
    for (const message of errors) console.error(`Error: ${message}`);
    return 1;
  }
  const staff = mode === 'grant';
  let orm: MikroORM | undefined;
  try {
    orm = await deps.openOrm();
    const em = orm.em.fork();
    const user = await em.findOne(UserEntity, { email });
    if (!user) {
      console.error(`Error: there is no account with this e-mail. Create it first (npm run user:create). Nothing was changed.`);
      return 1;
    }
    const entry: AuditEntry = {
      id: (deps.uuid ?? randomUUID)(), at: (deps.now?.() ?? new Date()).toISOString(), actorUserId: null, actorName: OPERATOR_ACTOR,
      action: staff ? 'platform.staff_granted' : 'platform.staff_revoked', targetType: 'user', targetId: user.id,
      restaurantId: null, organizationId: null, details: { via: 'cli' }
    };
    const { changed } = await new PgPlatformWriteRepository({ em }).setStaff(user.id, staff, entry);
    if (!changed) console.log(staff ? `${email} is already platform staff. Nothing was changed.` : `${email} is not platform staff. Nothing was changed.`);
    else console.log(staff ? `${email} is now platform staff (audit: platform.staff_granted). It takes effect on the next request.` : `${email} is no longer platform staff (audit: platform.staff_revoked). It takes effect on the next request.`);
    return 0;
  } catch (e) {
    if ((e as { code?: unknown })?.code === 'last_staff') {
      console.error('Error: this is the last platform staff account; grant the flag to another account first. Nothing was changed.');
      return 1;
    }
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    await orm?.close(true);
  }
}
