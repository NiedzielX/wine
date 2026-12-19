import { getDictionary } from '@/server/i18n';
import type { UnavailableRestaurant } from '@/server/guest-page';

/**
 * G15 (spec 2026-11-04-platform-admin-and-multi-venue, Q4, R5, R17): what EVERY page of a paused or archived restaurant
 * shows, the waiter's pages included. The restaurant's name and nothing else of it: no reason, no menu, no theme or logo
 * (the layout drops the theme too, R17b), no "AI", no script; HTTP 200 (a printed QR code never leads to a 404),
 * `noindex` from the restaurant layout, `no-store` like every dynamic page. E15 shows the same page for a lapsed subscription.
 */
export function RestaurantUnavailable({ name, locale }: UnavailableRestaurant) {
  const t = getDictionary(locale).guest.unavailable;
  return (
    <main className="grid flex-1 content-center justify-items-center gap-3 px-6 py-16 text-center" data-guest-unavailable>
      <p className="font-serif text-h2 leading-tight">{name}</p>
      <h1 className="max-w-[28ch] text-body font-semibold text-ink">{t.title}</h1>
      <p className="max-w-[34ch] text-body text-ink-2">{t.text(name)}</p>
    </main>
  );
}
