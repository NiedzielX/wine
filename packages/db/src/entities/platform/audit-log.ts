import { defineEntity, p, type InferEntity } from '@mikro-orm/postgresql';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES, type AuditDetails } from '@wine-match/core';

/**
 * The platform audit trail (spec 2026-11-04-platform-admin-and-multi-venue, R12, Q12). Append-only for the application:
 * written only in the transaction of the change it records (`PgPlatformWriteRepository`), read by `PgAuditLogRepository`,
 * deleted only by the operator's retention (`PgAuditRetentionRepository`, E21). User, restaurant and organization ids are
 * plain columns without a foreign key: the trail outlives what it names. `action` is checked against the whitelist; an
 * epic that adds an action adds a migration of the CHECK with it.
 */
export const AuditLogEntity = defineEntity({
  name: 'AuditLog',
  tableName: 'audit_log',
  properties: {
    id: p.uuid().primary(),
    at: p.datetime(),
    /** null for the operator's command line: no account behind it */
    actorUserId: p.uuid().nullable(),
    actorName: p.string(),
    action: p.enum([...AUDIT_ACTIONS] as const),
    targetType: p.enum([...AUDIT_TARGET_TYPES] as const),
    targetId: p.uuid(),
    restaurantId: p.uuid().nullable(),
    organizationId: p.uuid().nullable(),
    /** only the keys of `AUDIT_DETAIL_KEYS`: never a password, a token or an e-mail address */
    details: p.json<AuditDetails>().defaultRaw(`'{}'`)
  },
  indexes: [{ properties: ['at'] }, { properties: ['restaurantId', 'at'] }]
});

export type AuditLogRow = InferEntity<typeof AuditLogEntity>;
