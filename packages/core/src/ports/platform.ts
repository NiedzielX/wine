import type { RestaurantStatus } from '../domain/types';

/**
 * The platform audit trail (spec 2026-11-04-platform-admin-and-multi-venue, R12, Q12). A whitelist: an entry with an action
 * that is not here is refused, so an epic that adds an action adds its name here in the same PR (E15 adds `billing.*`).
 * The table's CHECK lists the same names.
 */
export const AUDIT_ACTIONS = [
  'restaurant.created', 'restaurant.suspended', 'restaurant.reactivated', 'restaurant.archived',
  'organization.created', 'organization.renamed', 'organization.restaurant_added', 'organization.restaurant_removed',
  'organization.member_added', 'organization.member_removed', 'organization.member_role_changed',
  'platform.staff_granted', 'platform.staff_revoked'
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_TARGET_TYPES = ['restaurant', 'organization', 'user'] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

/**
 * The only keys `details` may carry (R12): never a password, a token, an e-mail address. Values are short scalars; `reason`
 * is the administrator's own words (3–500 characters, R7). New phases add keys here, not ad hoc.
 */
export const AUDIT_DETAIL_KEYS = ['reason', 'from', 'to', 'via', 'status_version', 'name', 'slug', 'role'] as const;
export type AuditDetails = Partial<Record<(typeof AUDIT_DETAIL_KEYS)[number], string | number | boolean | null>>;

/** One entry of the platform trail. User and restaurant ids without a foreign key: the trail outlives what it names. */
export interface AuditEntry {
  id: string;
  at: string;
  /** null for the operator's command line (`platform:grant-staff`, `restaurant:create`): no account behind it */
  actorUserId: string | null;
  actorName: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  restaurantId: string | null;
  organizationId: string | null;
  details: AuditDetails;
}

export interface AuditLogFilter {
  action?: AuditAction;
  target?: { type: AuditTargetType; id: string };
  restaurantId?: string;
  /** ISO times, both inclusive */
  from?: string;
  to?: string;
  /** paging: only entries older than this one in the listing order (`at`, then `id`, both descending) */
  before?: { at: string; id: string };
  /** at most `MAX_AUDIT_ENTRIES` (the default is `DEFAULT_AUDIT_ENTRIES`) */
  limit?: number;
}

/**
 * Reading the platform trail (only platform staff reads it, P6 in F2). Append-only for the application: this port has NO
 * update and NO delete (AC5); entries are written only by the write ports, in the transaction of the change they record.
 * Newest first: `at desc, id desc`.
 */
export interface AuditLogRepository {
  list(filter?: AuditLogFilter): Promise<AuditEntry[]>;
}

/**
 * Removing old entries is the operator's job alone (retention, E21 Q10, `retention:run`): this port is implemented for
 * PostgreSQL but never registered in the application's container (structural test on `container.ts`).
 */
export interface AuditRetentionRepository {
  /** Deletes the entries written before `at`; returns how many. */
  deleteBefore(at: string): Promise<number>;
}

/** A change of a restaurant's life cycle (R7), written together with its audit entry. */
export interface RestaurantStatusChange {
  status: RestaurantStatus;
  /** the `status_version` the caller read; a different stored one is a `VersionConflictError` */
  expectedVersion: number;
}

/**
 * The platform's commands that change data, each in ONE transaction with its audit entry (Q12, AC4): when the entry
 * cannot be written, nothing changes; when the change fails, no entry remains. Platform ports are not scoped by one
 * restaurant: they are called only by platform services after `authorizePlatform`, or by operator commands (O1).
 */
export interface PlatformWriteRepository {
  /**
   * Sets the status, raises `status_version` by one and appends `entry` (which must name this restaurant as target and as
   * `restaurantId`). `NotFoundError` for an unknown restaurant, `VersionConflictError` for a stale version. The transition
   * rules (R7) are the service's (F2); this only stores.
   */
  setRestaurantStatus(restaurantId: string, change: RestaurantStatusChange, entry: AuditEntry): Promise<{ status: RestaurantStatus; statusVersion: number }>;
  /** The restaurant's current status and `status_version`, or null for an unknown id. */
  restaurantStatus(restaurantId: string): Promise<{ status: RestaurantStatus; statusVersion: number } | null>;
  /**
   * Grants or revokes platform staff (Q1, AC7) and appends `entry` (`platform.staff_granted|staff_revoked`, target the user).
   * Under a lock on the staff accounts: revoking the last staff account is `InvariantError('last_staff')`. A user who already
   * has the wanted flag is left alone and no entry is written (`changed: false`). `NotFoundError` for an unknown user.
   */
  setStaff(userId: string, staff: boolean, entry: AuditEntry): Promise<{ changed: boolean }>;
}
