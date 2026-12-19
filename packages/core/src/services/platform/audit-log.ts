import { InvariantError } from '../../errors';
import { AUDIT_ACTIONS, AUDIT_DETAIL_KEYS, AUDIT_TARGET_TYPES, type AuditEntry } from '../../ports/platform';

/** The longest `reason` (R7); every other detail value is far shorter. */
export const MAX_AUDIT_REASON = 500;
const MAX_DETAIL_VALUE = 120;
/** Most entries one page of the trail returns; a request for more gets this many. */
export const MAX_AUDIT_ENTRIES = 200;
export const DEFAULT_AUDIT_ENTRIES = 50;

/** The page size for a requested `limit`: the default when absent, at least 1, at most `MAX_AUDIT_ENTRIES`. */
export const auditLimit = (limit?: number): number =>
  limit === undefined || !Number.isFinite(limit) ? DEFAULT_AUDIT_ENTRIES : Math.min(MAX_AUDIT_ENTRIES, Math.max(1, Math.floor(limit)));

/** The listing order of the trail: `at desc, id desc` (AC5). */
export const auditOrder = (a: Pick<AuditEntry, 'at' | 'id'>, b: Pick<AuditEntry, 'at' | 'id'>): number =>
  Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/**
 * What the platform trail may store (spec 2026-11-04-platform-admin-and-multi-venue, R12), enforced by every repository
 * before it writes: a known action and target type, only the keys of `AUDIT_DETAIL_KEYS` with scalar values, no e-mail
 * address in the details, a reason of at most 500 characters. An entry that breaks a rule is refused, not trimmed.
 */
export function assertValidAuditEntry(e: AuditEntry): void {
  const bad = (code: string, message: string) => new InvariantError(code, message);
  if (!(AUDIT_ACTIONS as readonly string[]).includes(e.action)) throw bad('invalid_audit_action', 'Unknown audit action.');
  if (!(AUDIT_TARGET_TYPES as readonly string[]).includes(e.targetType)) throw bad('invalid_audit_entry', 'Unknown audit target type.');
  if (!e.id || !e.targetId || !e.actorName.trim() || Number.isNaN(Date.parse(e.at))) throw bad('invalid_audit_entry', 'An audit entry needs an id, a target, an author and a time.');
  const allowed: readonly string[] = AUDIT_DETAIL_KEYS;
  for (const [key, value] of Object.entries(e.details)) {
    if (!allowed.includes(key)) throw bad('invalid_audit_details', `Audit detail key "${key}" is not allowed.`);
    if (value !== null && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') throw bad('invalid_audit_details', `Audit detail "${key}" must be a scalar.`);
    const max = key === 'reason' ? MAX_AUDIT_REASON : MAX_DETAIL_VALUE;
    if (typeof value === 'string' && (value.length > max || value.includes('@'))) throw bad('invalid_audit_details', `Audit detail "${key}" may not hold an address or a long text.`);
  }
}

/** The entry of a restaurant's status change: a `restaurant.*` action about this restaurant. */
export function assertRestaurantStatusEntry(restaurantId: string, e: AuditEntry): void {
  assertValidAuditEntry(e);
  if (!['restaurant.suspended', 'restaurant.reactivated', 'restaurant.archived'].includes(e.action)) throw new InvariantError('invalid_audit_action', 'A status change needs a status action.');
  if (e.targetType !== 'restaurant' || e.targetId !== restaurantId || e.restaurantId !== restaurantId) throw new InvariantError('audit_target_mismatch', 'The entry names another restaurant.');
}

/** The entry of a change of platform staff: `platform.staff_granted` or `platform.staff_revoked` about this user. */
export function assertStaffEntry(userId: string, staff: boolean, e: AuditEntry): void {
  assertValidAuditEntry(e);
  if (e.action !== (staff ? 'platform.staff_granted' : 'platform.staff_revoked')) throw new InvariantError('invalid_audit_action', 'The entry names another staff change.');
  if (e.targetType !== 'user' || e.targetId !== userId || e.restaurantId !== null || e.organizationId !== null) throw new InvariantError('audit_target_mismatch', 'The entry names another user.');
}

/** Whether an entry passes the listing filter (shared by the in-memory repository and the tests). */
export function auditMatches(e: AuditEntry, f: { action?: string; target?: { type: string; id: string }; restaurantId?: string; from?: string; to?: string; before?: { at: string; id: string } }): boolean {
  if (f.action && e.action !== f.action) return false;
  if (f.target && (e.targetType !== f.target.type || e.targetId !== f.target.id)) return false;
  if (f.restaurantId && e.restaurantId !== f.restaurantId) return false;
  const at = Date.parse(e.at);
  if (f.from && at < Date.parse(f.from)) return false;
  if (f.to && at > Date.parse(f.to)) return false;
  if (f.before && auditOrder(f.before, e) >= 0) return false;
  return true;
}
