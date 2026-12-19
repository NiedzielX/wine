import { ForbiddenError, RestaurantSuspendedError } from '../errors';
import { isServable } from '../services/restaurants/availability';
import type { Membership, Principal, Role } from './types';

/**
 * What each role may do in a restaurant (docs/USER_ROLES.md). One table, one function:
 * the dashboard, the server actions and the API all ask `can()`.
 * The Wine Director decides pairings; the owner / general manager runs the business but does not
 * decide pairings, so "Sommelier’s pairing" always means a sommelier's decision.
 */
export type Permission =
  | 'panel.view' | 'pairings.decide' | 'wines.toggle' | 'publish' | 'settings.change' | 'import.manage' | 'restaurant.edit'
  // E12 owns this table; other epics append their entries after these (spec 2026-11-04-staff-accounts-and-roles, R1)
  | 'team.manage' | 'audit.view' | 'staff.lookup'
  // E13 (spec 2026-11-04-panel-completion, R8): editing taste profiles of dishes and wines
  | 'profiles.edit'
  // catalog field editing (spec 2026-11-16-catalog-field-editing, R9): name, description, category, price of dishes; producer, prices, listing of wines
  | 'catalog.edit'
  // restaurant picks (spec 2026-11-18-restaurant-picks, R4): the owner and the general manager change the set; the Wine Director only sees it (`panel.view`)
  | 'picks.edit'
  // results report (spec 2026-11-18-owner-proof-report, R10): the owner and the general manager read it (`proof.view`) and set the launch day (`proof.manage`); the Wine Director has a stake in the result and sees neither
  | 'proof.view' | 'proof.manage';

const BUSINESS: Permission[] = ['panel.view', 'wines.toggle', 'publish', 'settings.change', 'import.manage', 'restaurant.edit', 'team.manage', 'audit.view', 'staff.lookup', 'profiles.edit', 'catalog.edit', 'picks.edit', 'proof.view', 'proof.manage'];

const MATRIX: Record<Role, readonly Permission[]> = {
  owner: BUSINESS,
  manager: BUSINESS,
  // the sommelier imports and publishes but does not edit the restaurant's own details (docs/USER_ROLES.md)
  sommelier: ['panel.view', 'pairings.decide', 'wines.toggle', 'publish', 'settings.change', 'import.manage', 'staff.lookup', 'profiles.edit', 'catalog.edit'],
  // waiters use the staff lookup (G9/G11) and have no dashboard login in the MVP: no `panel.view`
  waiter: ['staff.lookup']
};

export const can = (role: Role, permission: Permission): boolean => MATRIX[role].includes(permission);

export const roleLabel = (role: Role): string =>
  ({ owner: 'Owner', manager: 'General Manager', sommelier: 'Wine Director', waiter: 'Waiter' })[role];

/** The caller's membership in this restaurant, or null when they have none. */
export function membershipFor(principal: Principal, slug: string): Membership | null {
  return principal.memberships.find((m) => m.restaurantSlug === slug) ?? null;
}

/**
 * Throws ForbiddenError unless the caller's role in the restaurant has the permission, and RestaurantSuspendedError when the
 * caller is a member of a paused or archived restaurant (spec 2026-11-04-platform-admin-and-multi-venue, R6: reads too).
 * A stranger gets ForbiddenError either way: the status of a restaurant is no business of a non-member. Returns the membership.
 */
export function authorize(principal: Principal, slug: string, permission: Permission): Membership {
  const m = membershipFor(principal, slug);
  if (!m) throw new ForbiddenError();
  if (!isServable(m.restaurantStatus)) throw new RestaurantSuspendedError();
  if (!can(m.role, permission)) throw new ForbiddenError();
  return m;
}

/**
 * What a platform administrator may do (spec 2026-11-04-platform-admin-and-multi-venue, R2). A separate list from
 * `Permission`: `can(role, …)` knows none of these, and the platform role gives no access to a restaurant's dashboard (Q2).
 * Other epics append their names (E15: `platform.billing.view`, `platform.billing.manage`).
 */
export type PlatformPermission = 'platform.view' | 'platform.restaurants.manage' | 'platform.organizations.manage' | 'platform.audit.view';
export const PLATFORM_PERMISSIONS: readonly PlatformPermission[] = ['platform.view', 'platform.restaurants.manage', 'platform.organizations.manage', 'platform.audit.view'];

/** Staff may do everything on the platform (every `platform.*` name); everyone else, a restaurant's owner included, nothing. */
export const canPlatform = (principal: Pick<Principal, 'platform'>, permission: PlatformPermission): boolean =>
  principal.platform.staff === true && permission.startsWith('platform.');

/** Throws ForbiddenError unless the caller is platform staff with the permission. */
export function authorizePlatform(principal: Pick<Principal, 'platform'>, permission: PlatformPermission): void {
  if (!canPlatform(principal, permission)) throw new ForbiddenError();
}
