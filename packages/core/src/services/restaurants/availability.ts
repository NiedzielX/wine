import type { Restaurant, RestaurantStatus } from '../../domain/types';
import type { RestaurantRepository } from '../../ports/repositories';

/**
 * Whether a restaurant serves guests and staff (spec 2026-11-04-platform-admin-and-multi-venue, R4): `active` and
 * `onboarding` do (an onboarding restaurant shows its published menu as before, O4); `paused` and `archived` do not.
 */
export const isServable = (status: RestaurantStatus): boolean => status === 'active' || status === 'onboarding';

/**
 * Why guests cannot use a restaurant now. `status` is the only reason in E14; E15 adds the subscription as a second
 * reason of the SAME state (one page G15, one API code), judged after the status (Q4).
 */
export type UnavailableReason = 'status';

export type RestaurantAvailability = { available: true } | { available: false; reason: UnavailableReason };

/**
 * The ONE guest-side rule (R5): every guest page (`guestContext`), the three public API routes and the guest services
 * ask this before reading anything else of the restaurant (R17a: no published view of a suspended restaurant).
 */
export function restaurantAvailability(restaurant: Pick<Restaurant, 'status'>): RestaurantAvailability {
  return isServable(restaurant.status) ? { available: true } : { available: false, reason: 'status' };
}

/**
 * The restaurant of this slug as the guest services see it: `null` for an unknown slug AND for a restaurant guests may
 * not use, the same answer, so a guest service that the gate was skipped for still shows nothing (R5, defence in depth).
 * The guest services read the restaurant only through this (structural test in `core/tests/restaurant-availability.test.ts`).
 */
export async function servableBySlug(restaurants: RestaurantRepository, slug: string): Promise<Restaurant | null> {
  const restaurant = await restaurants.findBySlug(slug);
  return restaurant && restaurantAvailability(restaurant).available ? restaurant : null;
}
