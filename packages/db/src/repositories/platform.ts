import { UniqueConstraintViolationException } from '@mikro-orm/core';
import type { EntityManager } from '@mikro-orm/postgresql';
import {
  InvariantError, NotFoundError, VersionConflictError, assertRestaurantStatusEntry, assertStaffEntry, auditLimit,
  type AuditAction, type AuditDetails, type AuditEntry, type AuditLogFilter, type AuditLogRepository, type AuditRetentionRepository, type AuditTargetType,
  type PlatformWriteRepository, type RestaurantStatus, type RestaurantStatusChange
} from '@wine-match/core';
import { isUuid } from './ids';

interface Deps { em: EntityManager }

interface AuditRow {
  id: string; at: Date; actor_user_id: string | null; actor_name: string; action: AuditAction; target_type: AuditTargetType; target_id: string;
  restaurant_id: string | null; organization_id: string | null; details: AuditDetails;
}

const toEntry = (r: AuditRow): AuditEntry => ({
  id: r.id, at: new Date(r.at).toISOString(), actorUserId: r.actor_user_id, actorName: r.actor_name, action: r.action, targetType: r.target_type, targetId: r.target_id,
  restaurantId: r.restaurant_id, organizationId: r.organization_id, details: r.details ?? {}
});

/**
 * Appends one entry inside the caller's transaction (`em` is the transaction's manager: `em.execute`, never
 * `getConnection().execute`, which would run outside it, lesson pg-execute-inside-transaction). A taken id is a domain error.
 */
export async function insertAuditEntry(em: EntityManager, e: AuditEntry): Promise<void> {
  try {
    await em.execute(
      `insert into audit_log (id, at, actor_user_id, actor_name, action, target_type, target_id, restaurant_id, organization_id, details)
       values (?, ?::timestamptz, ?, ?, ?, ?, ?, ?, ?, ?::jsonb)`,
      [e.id, new Date(e.at), e.actorUserId, e.actorName, e.action, e.targetType, e.targetId, e.restaurantId, e.organizationId, JSON.stringify(e.details)]
    );
  } catch (err) {
    if (err instanceof UniqueConstraintViolationException) throw new InvariantError('duplicate_audit_entry', 'An audit entry with this id already exists.');
    throw err;
  }
}

/** The platform trail in PostgreSQL: read only (spec 2026-11-04-platform-admin-and-multi-venue, AC5). */
export class PgAuditLogRepository implements AuditLogRepository {
  private readonly em: EntityManager;
  constructor({ em }: Deps) { this.em = em; }

  async list(filter: AuditLogFilter = {}) {
    const where: string[] = ['true'];
    const params: unknown[] = [];
    if (filter.action) { where.push('action = ?'); params.push(filter.action); }
    if (filter.target) {
      if (!isUuid(filter.target.id)) return [];
      where.push('target_type = ? and target_id = ?'); params.push(filter.target.type, filter.target.id);
    }
    if (filter.restaurantId) {
      if (!isUuid(filter.restaurantId)) return [];
      where.push('restaurant_id = ?'); params.push(filter.restaurantId);
    }
    if (filter.from) { where.push('at >= ?::timestamptz'); params.push(new Date(filter.from)); }
    if (filter.to) { where.push('at <= ?::timestamptz'); params.push(new Date(filter.to)); }
    // the listing order is (at, id) descending; a page continues strictly after the cursor in that order
    if (filter.before) {
      if (!isUuid(filter.before.id)) return [];
      where.push('(at < ?::timestamptz or (at = ?::timestamptz and id < ?::uuid))');
      params.push(new Date(filter.before.at), new Date(filter.before.at), filter.before.id);
    }
    params.push(auditLimit(filter.limit));
    const rows = await this.em.getConnection().execute<AuditRow[]>(
      `select id, at, actor_user_id, actor_name, action, target_type, target_id, restaurant_id, organization_id, details
       from audit_log where ${where.join(' and ')} order by at desc, id desc limit ?`, params
    );
    return rows.map(toEntry);
  }
}

/**
 * The operator's retention of the trail (E21 Q10, `retention:run`). Deliberately NOT registered in the application's
 * container: no page, action or route can delete an entry (structural test in `app/tests/unit/platform-container.test.ts`).
 */
export class PgAuditRetentionRepository implements AuditRetentionRepository {
  private readonly em: EntityManager;
  constructor({ em }: Deps) { this.em = em; }

  async deleteBefore(at: string) {
    const rows = await this.em.getConnection().execute<Array<{ id: string }>>('delete from audit_log where at < ?::timestamptz returning id', [new Date(at)]);
    return rows.length;
  }
}

/**
 * Platform commands with their audit entry in ONE transaction (Q12, AC4). Not scoped by one restaurant: called only by the
 * platform services after `authorizePlatform`, or by the operator's commands (O1).
 */
export class PgPlatformWriteRepository implements PlatformWriteRepository {
  private readonly em: EntityManager;
  constructor({ em }: Deps) { this.em = em; }

  /**
   * Locks the restaurant row, compares `status_version`, updates status and version, then inserts the entry: a failed insert
   * rolls the update back, a failed update (stale version, unknown id) is thrown before the insert.
   */
  async setRestaurantStatus(restaurantId: string, change: RestaurantStatusChange, entry: AuditEntry) {
    assertRestaurantStatusEntry(restaurantId, entry);
    if (!isUuid(restaurantId)) throw new NotFoundError('Restaurant');
    try {
      return await this.em.transactional(async (em) => {
        const [row] = await em.execute<Array<{ status_version: number }>>('select status_version from restaurant where id = ? for update', [restaurantId]);
        if (!row) throw new NotFoundError('Restaurant');
        if (Number(row.status_version) !== change.expectedVersion) throw new VersionConflictError();
        const [updated] = await em.execute<Array<{ status: RestaurantStatus; status_version: number }>>(
          'update restaurant set status = ?, status_version = status_version + 1 where id = ? returning status, status_version', [change.status, restaurantId]
        );
        await insertAuditEntry(em, entry);
        return { status: updated.status, statusVersion: Number(updated.status_version) };
      });
    } finally {
      this.em.clear();
    }
  }

  async restaurantStatus(restaurantId: string) {
    if (!isUuid(restaurantId)) return null;
    const [row] = await this.em.getConnection().execute<Array<{ status: RestaurantStatus; status_version: number }>>('select status, status_version from restaurant where id = ?', [restaurantId]);
    return row ? { status: row.status, statusVersion: Number(row.status_version) } : null;
  }

  /**
   * Locks every staff account and the target in one statement ordered by id (two revocations take the locks in the same
   * order and run one after the other: the second finds the last staff account and is refused), then flips the flag and
   * inserts the entry in the same transaction.
   */
  async setStaff(userId: string, staff: boolean, entry: AuditEntry) {
    assertStaffEntry(userId, staff, entry);
    if (!isUuid(userId)) throw new NotFoundError('User');
    try {
      return await this.em.transactional(async (em) => {
        const locked = await em.execute<Array<{ id: string; is_staff: boolean }>>('select id, is_staff from app_user where is_staff or id = ? order by id for update', [userId]);
        const target = locked.find((r) => r.id === userId);
        if (!target) throw new NotFoundError('User');
        if (target.is_staff === staff) return { changed: false };
        if (!staff && locked.filter((r) => r.is_staff).length <= 1) throw new InvariantError('last_staff', 'The platform must keep at least one staff account.');
        await em.execute('update app_user set is_staff = ? where id = ?', [staff, userId]);
        await insertAuditEntry(em, entry);
        return { changed: true };
      });
    } finally {
      this.em.clear();
    }
  }
}
