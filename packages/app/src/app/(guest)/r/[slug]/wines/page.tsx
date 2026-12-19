import { prefsSummary, prefsToQuery, styleLabel, type Wine } from '@wine-match/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Button, EmptyState, LanguageSwitch, TopBar } from '../../../_components/guest-ui';
import { PrefChips } from '../../../_components/pref-chips';
import { guestContext, notFound, type SearchParams } from '@/server/guest-page';
import { formatPrice, getI18n } from '@/server/i18n';
import { trackUsage } from '@/server/usage-events';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.guest.meta.wineList };
}

type Props = { params: Promise<{ slug: string }>; searchParams: SearchParams };

/**
 * G16, "list" state — the guest's wine list (spec 2026-11-04-guest-experience-completion, F3, Q13, R7): the visible,
 * active wines of the published version by style, each with its number on the printed list and its glass and bottle
 * prices. Colour, serving and budget are the same URL parameters and the same filter as on G3 (`passesHardFilters`),
 * as links inside a native `details` (open while a filter is on), so everything works without JavaScript. Each wine
 * links to G7 and to the dishes for it (G16, "dishes for this wine").
 */
export default async function WineListPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { prefs, services, t, locale, session, href, langHrefs } = await guestContext(searchParams);
  const data = await services.recommendationService.wineList(slug, prefs, locale);
  if (!data) notFound();
  const { restaurant, list } = data;
  const l = t.guest.wineList;
  const path = `/r/${slug}/wines`;
  const active = prefsSummary(prefs, locale);
  const wines = list.sections.flatMap((s) => s.wines);

  const row = (w: Wine) => (
    <li key={w.id} data-wine={w.id} className="border-b border-line py-4 last:border-b-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 className="font-serif text-lead leading-tight">
            <Link href={href(`/r/${slug}/wine/${w.id}`, prefs)} className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-wine">{w.name}</Link>
          </h3>
          <p className="text-small text-ink-2">{w.producer}, {w.region} {w.vintage === 'NV' ? '' : w.vintage}</p>
        </div>
        {w.listNumber !== undefined && <span className="text-small text-ink-3 tabular-nums">{l.listNo(w.listNumber)}</span>}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-body tabular-nums">
        {w.glassPrice !== null ? <span>{l.glass(w.glassPour, formatPrice(w.glassPrice, locale))}</span> : <span className="text-ink-2">{l.notByGlass}</span>}
        <span>{l.bottle(w.bottleSize, formatPrice(w.bottlePrice, locale))}</span>
      </p>
      <Link href={href(`/r/${slug}/wine/${w.id}/dishes`, prefs)} data-goes-with={w.id}
        className="-ml-1 mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-full px-1 text-body font-semibold text-wine underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-wine">
        {l.goesWith}
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
      </Link>
    </li>
  );

  await trackUsage(services, restaurant, session, [{ name: 'wine_list_viewed', props: { prefs: prefsToQuery(prefs), wineIds: wines.map((w) => w.id) } }]);
  return (
    <>
      <TopBar back={href(`/r/${slug}`, prefs)} title={restaurant.name} t={t} langSwitch={<LanguageSwitch locale={locale} hrefs={langHrefs(path)} t={t} />} />
      <main className="flex-1 px-5 pt-5 pb-10 lg:mx-auto lg:w-full lg:max-w-[720px]">
        <h1 className="font-serif text-h1 leading-[1.08] tracking-tight">{l.title}</h1>
        <p className="mt-1.5 text-body text-ink-2">{l.lead}</p>

        <details open={active.length > 0} className="mt-4 rounded-xl border border-line bg-surface px-4">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-body font-semibold focus-visible:outline-2 focus-visible:outline-wine">
            <span>{active.length ? l.filtersActive(active.length) : l.filters}</span>
            <span className="text-small font-normal text-ink-2">{l.count(list.shown)}</span>
          </summary>
          <div className="pb-4">
            <PrefChips prefs={prefs} hrefFor={(p) => href(path, p)} t={t} locale={locale} />
          </div>
        </details>

        {list.shown === 0 ? (
          list.filteredOut > 0
            ? <EmptyState title={l.noneTitle} text={l.noneText} action={<Button href={href(path)} variant="secondary">{l.clearFilters}</Button>} />
            : <EmptyState title={l.emptyTitle} text={l.emptyText} />
        ) : (
          <>
            {list.sections.length > 1 && (
              <nav aria-label={l.sections} className="sticky top-[57px] z-10 -mx-5 mt-4 flex gap-1.5 overflow-x-auto bg-paper px-5 py-2.5">
                {list.sections.map((s) => <a key={s.style} href={`#style-${s.style}`} className="inline-flex min-h-9 items-center rounded-full border border-control bg-surface px-3.5 text-small font-medium whitespace-nowrap">{styleLabel(s.style, locale)}</a>)}
              </nav>
            )}
            {list.sections.map((s) => (
              <section key={s.style} id={`style-${s.style}`} aria-labelledby={`style-${s.style}-title`} className="scroll-mt-28">
                <h2 id={`style-${s.style}-title`} className="mt-7 mb-1 font-serif text-h2">{styleLabel(s.style, locale)}</h2>
                <ul>{s.wines.map(row)}</ul>
              </section>
            ))}
          </>
        )}
      </main>
    </>
  );
}
