import type { Wine } from '@wine-match/core';
import { NextResponse } from 'next/server';

/** Error body of docs/API_SPECIFICATION.md: `{ error: { code, message, fields? } }`. */
export function apiError(status: number, code: string, message: string, fields?: Record<string, string>) {
  return NextResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status });
}

/**
 * The public API's answer for a paused or archived restaurant (spec 2026-11-04-platform-admin-and-multi-venue, Q4, R5): 403
 * `restaurant_unavailable`, the same for every reason (E15 adds a lapsed subscription), never cached, without any data of the
 * restaurant. Ask `restaurantUnavailable(c, slug)` before the service: the published view is never read (R17a).
 */
export async function restaurantUnavailable(c: { restaurantService: { guestAccess(slug: string): Promise<{ available: boolean } | null> } }, slug: string): Promise<NextResponse | null> {
  const access = await c.restaurantService.guestAccess(slug);
  if (!access || access.available) return null;
  const res = apiError(403, 'restaurant_unavailable', 'This restaurant’s recommendations are temporarily unavailable.');
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/** Public cache policy for guest endpoints: CDN for a minute, stale-while-revalidate for ten. */
export const PUBLIC_CACHE = { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=600' };

/** The wine fields the public API exposes (no profile internals). */
export function publicWine(w: Wine) {
  return {
    id: w.id, producer: w.producer, name: w.name, vintage: w.vintage, region: w.region, colour: w.colour,
    glassPrice: w.glassPrice, glassPourMl: w.glassPour, bottlePrice: w.bottlePrice, listNumber: w.listNumber ?? null
  };
}
