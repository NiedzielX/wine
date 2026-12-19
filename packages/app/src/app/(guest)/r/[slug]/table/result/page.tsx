import { ENGINE_FACTS, MAX_TABLE_DISHES, parseDishIds, parsePeople } from '@wine-match/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Button, DishScores, EmptyState, Explain, LanguageSwitch, Notice, PeopleLinks, Price, Score, TableFitLine, TableQuantityLine, TopBar } from '../../../../_components/guest-ui';
import { isDomainError } from '@/server/domain-errors';
import { guestContext, notFound, type SearchParams } from '@/server/guest-page';
import { formatPrice, getI18n } from '@/server/i18n';
import { trackUsage } from '@/server/usage-events';
import { RestaurantUnavailable } from '../../_components/unavailable';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.guest.meta.tableResult };
}

type Props = { params: Promise<{ slug: string }>; searchParams: SearchParams };

/**
 * G6 — best wine for the table (spec 2026-10-16-whole-table-waiter-path, phase 3, R9): under each bottle the line
 * "works with n of m dishes" (`table.fit`) instead of the old reason, per-dish bars of the raw engine score, no numbers
 * when the restaurant hides percentages, and a budget that rules out every bottle is relaxed with a notice.
 * One explanation, "How is the overall match worked out?", above the card and outside its link: E08's paragraph and
 * E07's points in one key (spec 2026-10-16-how-it-works-explanations, phase 2, Q15). The card's header has no seal.
 * Phase 4 (R16): under the card "How many people are drinking wine?" as links 2–8; only after a choice (`people`, no
 * default — Q4) the line "For 6 people: 3 bottles · 960 zł" (`table.quantity`). `people` travels on to G7 and G8.
 */
export default async function TableResultPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const ctx = await guestContext(searchParams, { slug });
  // a paused or archived restaurant: G15 and nothing else of it is read (spec 2026-11-04-platform-admin-and-multi-venue, R5)
  if (ctx.unavailable) return <RestaurantUnavailable {...ctx.unavailable} />;
  const { q, prefs, services, t, locale, session, href, langHrefs } = ctx;
  const ids = parseDishIds(q);
  const people = parsePeople(q);
  const peopleParam = people === null ? undefined : String(people);
  const tablePath = href(`/r/${slug}/table`, prefs, { dishes: ids.join(','), people: peopleParam });
  const langSwitch = <LanguageSwitch locale={locale} hrefs={langHrefs(`/r/${slug}/table/result`)} t={t} />;
  const l = t.guest.tableResult;
  let out;
  try {
    out = await services.recommendationService.forTable(slug, ids, prefs, locale, { relaxBudget: true, people });
  } catch (e) {
    if (!isDomainError(e, 'table_needs_two_dishes')) throw e;
    const menu = await services.catalogService.publishedMenu(slug, locale);
    if (!menu) notFound();
    await trackUsage(services, menu.restaurant, session, []);
    return (
      <>
        <TopBar back={href(`/r/${slug}/table`)} title={menu.restaurant.name} t={t} langSwitch={langSwitch} />
        <main className="flex-1 px-5 lg:mx-auto lg:w-full lg:max-w-[720px]"><EmptyState title={l.needTwoTitle} text={l.needTwoText} action={<Button href={tablePath}>{l.chooseDishes}</Button>} /></main>
      </>
    );
  }
  if (!out) notFound();
  const { restaurant, result } = out;
  const showScores = restaurant.settings?.showScores ?? true;
  const menu = await services.catalogService.publishedMenu(slug, locale);
  const chosen = ids.map((id) => menu?.dishes.find((d) => d.id === id)).filter((d) => !!d);
  const tableParam = ids.join(',');
  const wineHref = (id: string) => href(`/r/${slug}/wine/${id}`, prefs, { table: tableParam, people: peopleParam });
  const [best, ...alts] = result.items;

  // the dishes the bottle was chosen for (published, the first MAX_TABLE_DISHES as the service takes them) and the wines
  // in display order; an empty result is recorded too (`wineIds: []`); `budgetRelaxed` when the budget was lifted (E08 R13)
  await trackUsage(services, restaurant, session, [{
    name: 'table_recommendation_viewed',
    props: {
      dishIds: chosen.slice(0, MAX_TABLE_DISHES).map((d) => d.id), wineIds: result.items.map((i) => i.wine.id), budgetRelaxed: result.notice !== null,
      ...(result.people !== null ? { people: result.people } : {})
    }
  }]);
  return (
    <>
      <TopBar back={tablePath} title={restaurant.name} t={t} langSwitch={langSwitch} />
      <main className="flex-1 px-5 pt-5 pb-10 lg:mx-auto lg:w-full lg:max-w-[720px]">
        <h1 className="font-serif text-h1 leading-tight">{l.title}</h1>
        <p className="mt-1 text-body text-ink-2">{l.dishes(chosen.length, chosen.map((d) => d.name).join(', '))}</p>
        {result.setAside.length > 0 && <Notice>{l.dessertsApart(result.setAside.map((d) => d.name).join(l.or))}</Notice>}
        <Explain id="tableResult" className="mt-2" summary={t.guest.explain.tableResult.summary} points={t.guest.explain.tableResult.points(ENGINE_FACTS, { showScores })} />
        {result.notice && <Notice>{result.notice}</Notice>}

        {!best ? (
          <EmptyState title={l.noneTitle} text={l.noneText} action={<Button href={tablePath} variant="secondary">{l.changePrefs}</Button>} />
        ) : (
          <>
            <Link href={wineHref(best.wine.id)} className="mt-6 block rounded-2xl border border-line bg-surface p-5 focus-visible:outline-2 focus-visible:outline-wine">
              {/* no seal in the header: the seal marks only a sommelier's pairing, next to its dish (E07 R7, AC11) */}
              <p className="text-small font-semibold text-wine">{l.recommended}</p>
              <div className="mt-3 grid grid-cols-[1fr_auto] items-start gap-3.5">
                <div>
                  <h2 className="font-serif text-h2 leading-[1.15]">{best.wine.name}</h2>
                  <p className="text-body text-ink-2">{best.wine.producer}, {best.wine.region}</p>
                  <TableFitLine fit={best.fit} t={t} />
                </div>
                <Score score={best.overall} colour={best.wine.colour} showScores={showScores} size={48} t={t} />
              </div>
              <div className="mt-4 grid gap-2.5 border-t border-line pt-4">
                <DishScores perDish={best.perDish} showScores={showScores} t={t} />
                {showScores && <div className="mt-1.5 flex items-baseline justify-between border-t border-line pt-3"><span>{l.overall}</span><b className="font-serif text-h2">{best.overall}%</b></div>}
              </div>
              <div className="mt-3"><Price wine={best.wine} serving="bottle" t={t} locale={locale} /></div>
            </Link>

            {/* how much wine: links outside the card's link; no amount until a number is chosen (R16, Q4); none by the glass */}
            {best.serving === 'bottle' && (
              <section data-table-people="" className="mt-4">
                {best.quantity && <TableQuantityLine quantity={best.quantity} t={t} locale={locale} className="text-body font-semibold tabular-nums" />}
                <PeopleLinks people={result.people} hrefFor={(n) => href(`/r/${slug}/table/result`, prefs, { dishes: tableParam, people: String(n) })} t={t} />
              </section>
            )}

            {alts.length > 0 && (
              <section className="mt-7">
                <h2 className="mb-1 text-body font-semibold">{l.others}</h2>
                {alts.map((a) => (
                  <Link key={a.wine.id} href={wineHref(a.wine.id)} className="grid grid-cols-[1fr_auto] items-start gap-3 border-b border-line py-4 last:border-b-0">
                    <div>
                      <h3 className="font-serif text-lead leading-tight">{a.wine.name}</h3>
                      <p className="text-small text-ink-2">{a.wine.producer}, {a.wine.region}</p>
                      <TableFitLine fit={a.fit} t={t} />
                      <div className="mt-2.5"><Price wine={a.wine} serving="bottle" t={t} locale={locale} /></div>
                    </div>
                    <Score score={a.overall} colour={a.wine.colour} showScores={showScores} size={36} t={t} />
                  </Link>
                ))}
              </section>
            )}

            {result.splitSuggested && result.split.length > 0 && (
              <section className="mt-6 rounded-2xl bg-line p-4">
                <h2 className="text-body font-semibold">{l.splitTitle}</h2>
                <p className="mt-1 mb-1.5 text-small text-ink-2">{l.splitText}</p>
                {result.split.map((s) => (
                  <Link key={s.dish.id} href={href(`/r/${slug}/wine/${s.wine.id}`, prefs, { dish: s.dish.id })} className="grid grid-cols-[1fr_auto] gap-2 border-b border-control py-2.5 text-body last:border-b-0">
                    <span><b>{s.dish.name}</b><br /><span className="text-ink-2">{s.wine.producer} {s.wine.name}</span></span>
                    <span className="tabular-nums">{formatPrice(s.wine.glassPrice ?? s.wine.bottlePrice, locale)}</span>
                  </Link>
                ))}
              </section>
            )}
          </>
        )}
      </main>
    </>
  );
}
