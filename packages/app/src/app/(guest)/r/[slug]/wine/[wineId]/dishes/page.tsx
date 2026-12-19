import { DEFAULT_RESTAURANT_SETTINGS, ENGINE_FACTS, styleLabel, type ReverseItem } from '@wine-match/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Button, EmptyState, Explain, LanguageSwitch, Score, Seal, TopBar } from '../../../../../_components/guest-ui';
import { guestContext, notFound, type SearchParams } from '@/server/guest-page';
import { formatPrice, getI18n } from '@/server/i18n';
import { trackUsage } from '@/server/usage-events';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.guest.meta.wineDishes };
}

type Props = { params: Promise<{ slug: string; wineId: string }>; searchParams: SearchParams };

/**
 * G16, "dishes for this wine" (spec 2026-11-04-guest-experience-completion, F3, Q12, R8): the published dishes this
 * wine goes with, from `recommendDishesForWine` (the same `pairingScore`, floor and sommelier tiers as G3). The
 * sommelier's pairs come first with the seal ("Sommelier's pairing", only `approved` / `modified`); the glass shows the
 * raw score, never boosted. No restaurant's pick here: picks order wines for a dish, and the wine is fixed. An unknown,
 * foreign or inactive wine is a 404. Each dish opens G7 for this wine with that dish (its match and "Choose this wine").
 */
export default async function WineDishesPage({ params, searchParams }: Props) {
  const { slug, wineId } = await params;
  const { prefs, services, t, locale, session, href, langHrefs } = await guestContext(searchParams);
  const data = await services.recommendationService.forWine(slug, wineId, locale);
  if (!data) notFound();
  const { restaurant, wine, result } = data;
  const { showScores, showUnreviewed } = restaurant.settings ?? DEFAULT_RESTAURANT_SETTINGS;
  const l = t.guest.wineDishes;
  const listHref = href(`/r/${slug}/wines`, prefs);

  const row = (i: ReverseItem) => (
    <li key={i.dish.id} data-dish={i.dish.id} data-tier={i.tier}>
      <Link href={href(`/r/${slug}/wine/${wine.id}`, prefs, { dish: i.dish.id })}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-b border-line py-4 focus-visible:outline-2 focus-visible:outline-wine">
        <div className="min-w-0">
          <h3 className="font-serif text-lead leading-tight">{i.dish.name}</h3>
          <p className="text-small text-ink-2 tabular-nums">{t.guest.categories[i.dish.category as keyof typeof t.guest.categories] ?? i.dish.category} · {formatPrice(i.dish.price, locale)}</p>
          {i.sommelier && (
            <p className="mt-2 flex flex-wrap gap-1.5">
              <span data-seal="sommelier" className="inline-flex items-center gap-1 rounded-full bg-brass-soft px-2.5 text-small leading-5 font-semibold text-brass-ink"><Seal className="size-3.5" />{t.guest.wines.sommelierPairing}</span>
            </p>
          )}
          <p className="mt-1.5 text-small leading-snug text-ink-2">{i.why}</p>
        </div>
        <Score score={i.matchScore} colour={wine.colour} showScores={showScores} size={36} t={t} />
      </Link>
    </li>
  );

  await trackUsage(services, restaurant, session, [{ name: 'wine_dishes_viewed', wineId: wine.id, props: { dishIds: result.items.map((i) => i.dish.id) } }]);
  return (
    <>
      <TopBar back={listHref} title={restaurant.name} t={t} langSwitch={<LanguageSwitch locale={locale} hrefs={langHrefs(`/r/${slug}/wine/${wine.id}/dishes`)} t={t} />} />
      <main className="flex-1 px-5 pt-5 pb-10 lg:mx-auto lg:w-full lg:max-w-[720px]">
        <header>
          <h1 className="font-serif text-h1 leading-[1.08] tracking-tight">{wine.name}</h1>
          <p className="mt-1.5 text-body text-ink-2">{wine.producer} · {styleLabel(wine.profile.style, locale)}, {wine.region}</p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-body tabular-nums">
            {wine.glassPrice !== null && <span>{t.guest.wineList.glass(wine.glassPour, formatPrice(wine.glassPrice, locale))}</span>}
            <span>{t.guest.wineList.bottle(wine.bottleSize, formatPrice(wine.bottlePrice, locale))}</span>
          </p>
        </header>

        <h2 className="mt-6 font-serif text-h2">{l.heading}</h2>
        <p className="mt-1 text-body text-ink-2">{l.lead}</p>
        <Explain id="wineDishes" className="mt-1" summary={t.guest.explain.wineDishes.summary} points={t.guest.explain.wineDishes.points(ENGINE_FACTS, { showScores, showUnreviewed, director: restaurant.wineDirector })} />

        {result.items.length === 0
          ? <EmptyState title={l.noneTitle} text={l.noneText} action={<Button href={listHref} variant="secondary">{l.backToList}</Button>} />
          : <ul className="mt-2">{result.items.map(row)}</ul>}

        <div className="mt-6 flex flex-wrap gap-2.5">
          <Button href={href(`/r/${slug}/wine/${wine.id}`, prefs)} variant="secondary">{l.aboutWine}</Button>
          {result.items.length > 0 && <Button href={listHref} variant="quiet">{l.backToList}</Button>}
        </div>
      </main>
    </>
  );
}
