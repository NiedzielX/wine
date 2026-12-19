import { InvariantError, NotFoundError, ValidationError } from '../../errors';
import type { Repositories, RestaurantDetails } from '../../ports/repositories';
import { restaurantThemeSchema, type RestaurantTheme } from '../../validators/restaurants/theme.schema';
import { restaurantAvailability, type UnavailableReason } from './availability';

/**
 * What the guest side may know of a restaurant before it reads anything else (spec 2026-11-04-platform-admin-and-multi-venue,
 * R5, R17): an available restaurant with its theme, or an unavailable one with its NAME only (G15: no theme, no logo, no
 * published data, R17a/b). The reason is for the code, never shown to the guest (Q4).
 */
export type GuestAccess =
  | { available: true; name: string; theme: RestaurantTheme | null }
  | { available: false; name: string; reason: UnavailableReason };

export type RestaurantServiceDeps = Pick<Repositories, 'restaurantRepository' | 'restaurantWriteRepository'>;

/**
 * Words that would collide with routes of the application. `accept`, `reset` and `account` are the dashboard routes beside
 * `[slug]` (spec E12 F2, R4); `platform` and `org` are `/admin/platform` and `/admin/org/[orgSlug]` (spec E14 Q9). Global for
 * every restaurant (R17c). A restaurant that already has one of them stops the E14 migration (`restaurants:check-reserved`).
 */
export const RESERVED_SLUGS = ['login', 'api', 'r', 'admin', 'static', 'assets', '_next', 'new', 'null', 'undefined', 'accept', 'reset', 'account', 'platform', 'org'];
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The one rule for a restaurant slug (it is printed on QR codes). Does not normalise: callers decide
 * whether to trim or lower-case first. `null` means the slug is acceptable.
 */
export function validateSlug(slug: string): 'invalid' | 'reserved' | null {
  if (slug.length < 2 || slug.length > 40 || !SLUG_PATTERN.test(slug)) return 'invalid';
  if (RESERVED_SLUGS.includes(slug)) return 'reserved';
  return null;
}

/** The restaurant's own details. The slug is part of every printed QR code: changing it breaks those codes. */
export class RestaurantService {
  private readonly d: RestaurantServiceDeps;

  constructor(deps: RestaurantServiceDeps) {
    this.d = deps;
  }

  /**
   * The guest-page theme of a restaurant (spec 2026-12-04-il-padrino-tenant, R4): live settings, like `showScores`, not
   * part of a published version. `null` for an unknown slug; `theme: null` for a restaurant with the Wine Match look.
   */
  async guestTheme(slug: string): Promise<{ theme: RestaurantTheme | null } | null> {
    const access = await this.guestAccess(slug);
    return access ? { theme: access.available ? access.theme : null } : null;
  }

  /**
   * The one guest-side gate (R5): every guest page (`guestContext`), the restaurant layout and the three public API routes
   * ask this once per request. `null` for an unknown slug. A paused or archived restaurant gives its name and nothing else:
   * the default theme (R17b), and no published view is read here or after (R17a).
   */
  async guestAccess(slug: string): Promise<GuestAccess | null> {
    const r = await this.d.restaurantRepository.findBySlug(slug);
    if (!r) return null;
    const availability = restaurantAvailability(r);
    if (!availability.available) return { available: false, name: r.name, reason: availability.reason };
    // a stored value outside the lists (e.g. edited by hand) gives the Wine Match look, never undefined colours
    const parsed = restaurantThemeSchema.safeParse(r.settings?.theme);
    return { available: true, name: r.name, theme: parsed.success ? parsed.data : null };
  }

  async updateDetails(slug: string, input: Partial<RestaurantDetails>): Promise<RestaurantDetails> {
    const r = await this.d.restaurantRepository.findBySlug(slug);
    if (!r) throw new NotFoundError('Restaurant');
    const next: RestaurantDetails = {
      name: (input.name ?? r.name).trim(), slug: (input.slug ?? r.slug).trim().toLowerCase(), address: (input.address ?? r.address).trim(),
      city: (input.city ?? r.city).trim(), wineDirector: (input.wineDirector ?? r.wineDirector).trim()
    };
    const fields: Record<string, string> = {};
    if (!next.name) fields.name = 'required';
    if (next.name.length > 120) fields.name = 'too_long';
    if (!next.wineDirector) fields.wineDirector = 'required';
    if (!next.address) fields.address = 'required';
    if (!next.city) fields.city = 'required';
    const slugProblem = validateSlug(next.slug);
    if (slugProblem) fields.slug = slugProblem;
    if (Object.keys(fields).length) throw new ValidationError('validation_failed', 'Check the highlighted details.', fields);
    try {
      await this.d.restaurantWriteRepository.updateDetails(r.id, next);
    } catch (e) {
      if (e instanceof InvariantError || (e as { code?: string })?.code === 'slug_taken') throw new ValidationError('slug_taken', 'Another restaurant already uses this address name.', { slug: 'taken' });
      throw e;
    }
    return next;
  }
}
