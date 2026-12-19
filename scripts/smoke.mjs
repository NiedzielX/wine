#!/usr/bin/env node
/**
 * Smoke test of a RUNNING app (guest pages, dashboard pages + public API): status codes and key content.
 *   npm run build && npm start        (in one terminal)
 *   npm run smoke                     (default http://localhost:3000, restaurant "halka")
 *   npm run smoke -- http://localhost:3101 halka
 *   npm run smoke -- --production https://wine.example.com my-restaurant
 *   npm run smoke -- --showcase http://localhost:3101        (the /demo pages; the app must run with SHOWCASE_MODE=calculator or demo)
 * Works against both data sources; ids are discovered through the API, nothing is hard-coded.
 *
 * The FULL run signs in with a demo account and CHANGES data (it switches a wine's `active` flag back and forth and creates
 * cancelled imports): run it against a trial instance, never a real installation. `--production` is the check for a real
 * installation: GET requests only, no sign-in, nothing that depends on the menu's content (spec 2026-10-15-production-deployment, R6).
 * Both modes send `X-Wine-Match-Synthetic: 1` on every request (R7).
 *
 * On an instance with SHOWCASE_MODE=demo use `--showcase` ONLY (GET only, no sign-in). The FULL run signs in with a demo account and fails
 * there BY DESIGN: the demo instance loads no accounts and refuses sign-in (spec 2026-11-04-sales-demo-and-roi-calculator, R9). `--production`
 * also expects a real restaurant and `/admin/login` with a form, so it fails on a demo instance as well.
 */
import { syntheticFetch } from './lib/synthetic-fetch.mjs';
import { visibleText } from './lib/visible-text.mjs';

const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const positional = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const PRODUCTION = flags.includes('--production');
const SHOWCASE = flags.includes('--showcase');
const unknownFlags = flags.filter((f) => f !== '--production' && f !== '--showcase');
if (unknownFlags.length || (PRODUCTION && SHOWCASE)) {
  console.error(`${unknownFlags.length ? `Unknown option ${unknownFlags.join(', ')}` : '--production and --showcase cannot be combined'}. Usage: node scripts/smoke.mjs [--production | --showcase] [url] [slug]`);
  process.exit(2);
}
const base = (positional[0] ?? 'http://localhost:3000').replace(/\/$/, '');
const slug = positional[1] ?? 'halka';
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
  console.error(`"${slug}" is not a restaurant slug (lower-case letters, digits and single hyphens). Usage: node scripts/smoke.mjs [--production] [url] [slug]`);
  process.exit(2);
}
const EMAIL = process.env.SMOKE_EMAIL ?? 'marta@halka.pl';      // demo accounts only: see .env.example
const PASSWORD = process.env.SMOKE_PASSWORD ?? 'demo-halka-2026';
let failures = 0;
let SESSION = '';   // cookie of the signed-in sommelier, used for dashboard requests

/** Every request of the smoke test is synthetic traffic (R7) and, with --production, a GET (R6): see lib/synthetic-fetch.mjs. */
const sent = [];
globalThis.fetch = syntheticFetch({ getOnly: PRODUCTION || SHOWCASE, sent });

async function check(name, path, { status = 200, has = [], hasNot = [], method = 'GET', body, redirect = 'follow', cookie, headers = {}, location } = {}) {
  const useCookie = cookie ?? (path.startsWith('/admin') ? SESSION : '');
  const res = await fetch(base + path, {
    method, redirect,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(useCookie ? { cookie: useCookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  // React separates adjacent text nodes with <!-- --> markers; strip them so assertions read naturally
  const text = (await res.text()).replace(/<!-- -->/g, '');
  const problems = [];
  if (res.status !== status) problems.push(`status ${res.status}, expected ${status}`);
  for (const s of has) if (!text.includes(s)) problems.push(`missing "${s}"`);
  for (const s of hasNot) if (text.includes(s)) problems.push(`unexpected "${s}"`);
  if (location !== undefined && !(res.headers.get('location') ?? '').includes(location)) problems.push(`Location "${res.headers.get('location')}" does not contain "${location}"`);
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${String(res.status).padEnd(3)} ${name}${problems.length ? `\n       ${problems.join('; ')}` : ''}`);
  if (problems.length) failures++;
  return { res, text };
}

const json = async (path) => (await fetch(base + path)).json();

function expect(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'}     ${name}${ok ? '' : `\n       ${detail}`}`);
  if (!ok) failures++;
}

async function apiLogin(email, password) {
  const res = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const text = await res.text();
  const setCookie = res.headers.getSetCookie?.() ?? [];
  return { res, text, body: (() => { try { return JSON.parse(text); } catch { return {}; } })(), setCookie, cookie: setCookie.map((c) => c.split(';')[0]).join('; ') };
}

/**
 * `--production` (R6): what can be checked on a real installation without signing in, writing or knowing the menu.
 * Needs DEMO_RESTAURANT_SLUG on the server to be the pilot's slug, otherwise `/` does not reach the restaurant.
 */
async function productionSmoke() {
  console.log(`Production smoke of ${base} for "${slug}" (GET only, no sign-in)`);
  const health = await check('health: the app can serve and the database answers', '/api/v1/health', { has: ['"status":"ok"'] });
  expect('health is never cached', /no-store/.test(health.res.headers.get('cache-control') ?? ''), health.res.headers.get('cache-control'));
  const root = await fetch(`${base}/`, { redirect: 'follow' });
  await root.arrayBuffer();
  expect('/ ends on the restaurant page (set DEMO_RESTAURANT_SLUG to this slug)', root.status === 200 && new URL(root.url).pathname.startsWith(`/r/${slug}`), `${root.status} ${root.url}`);
  await check('guest start page', `/r/${slug}`, { has: ['<html'] });
  const menu = await check('public menu API', `/api/v1/public/restaurants/${slug}/menu`, { has: [`"slug":"${slug}"`] });
  let body = null;
  try { body = JSON.parse(menu.text); } catch { /* reported below */ }
  const dishes = Array.isArray(body?.categories) ? body.categories.flatMap((c) => (Array.isArray(c?.dishes) ? c.dishes : null)) : null;
  expect('public menu API has the documented shape (restaurant, categories with dishes)', body?.restaurant?.slug === slug && dishes !== null && !dishes.includes(null) && dishes.every((d) => typeof d?.id === 'string' && typeof d?.name === 'string' && typeof d?.price === 'number'), menu.text.slice(0, 200));
  await check('sign-in page', '/admin/login', { cookie: '', has: ['<form'] });
  await check('a session route without a session is 401', '/api/v1/auth/me', { status: 401, has: ['unauthenticated'] });
  const hdrRes = await fetch(`${base}/r/${slug}`);
  await hdrRes.body?.cancel();
  const hdr = hdrRes.headers;
  expect('security headers: nosniff and a referrer policy', hdr.get('x-content-type-options') === 'nosniff' && !!hdr.get('referrer-policy'), `${hdr.get('x-content-type-options')} / ${hdr.get('referrer-policy')}`);
  const adminRes = await fetch(`${base}/admin/login`);
  await adminRes.body?.cancel();
  const adminHdr = adminRes.headers;
  expect('dashboard responses are never cached or framed', /no-store/.test(adminHdr.get('cache-control') ?? '') && adminHdr.get('x-frame-options') === 'DENY', `${adminHdr.get('cache-control')} / ${adminHdr.get('x-frame-options')}`);
  expect('every request was a GET (and carried the synthetic header)', sent.length > 0 && sent.every((r) => r.method === 'GET'), JSON.stringify(sent.filter((r) => r.method !== 'GET')));
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll production smoke checks passed');
  process.exit(failures ? 1 : 0);
}
/**
 * `--showcase` (spec 2026-11-04-sales-demo-and-roi-calculator, phases F1 and F2): the public calculator pages and the tour of an instance
 * that runs with SHOWCASE_MODE=calculator or demo (in demo mode also the guide, its links with the ribbon and the switched-off sign-in). GET only, no sign-in, no data read. Needs the words "założenie" / "assumption" (every number is an
 * assumption, R3) and refuses "AI" anywhere in the HTML (N02), a cookie, and a missing noindex.
 */
async function showcaseSmoke() {
  console.log(`Showcase smoke of ${base} (GET only)`);
  const NBSP = '\u00a0';
  const noAi = (name, text) => expect(`${name}: no "AI" wording`, !/\bAI\b|sztuczn/i.test(visibleText(text)), 'found AI wording');
  const pl = await check('DM2 calculator in Polish', '/demo/roi?lang=pl', { has: ['Kalkulator zwrotu', 'założenie zespołu', 'Czym to jest', `9${NBSP}110${NBSP}zł`, 'Dodatkowa marża po opłacie za plan (założenie)', 'method="get"'], hasNot: ['zmierzon', 'gwarantowan', 'wynik pilotażu'] });
  noAi('DM2 pl', pl.text);
  const en = await check('DM2 calculator in English', '/demo/roi?lang=en', { has: ['Return calculator', 'team assumption', 'What this is', '9,110', 'Extra margin after the plan fee (assumption)'], hasNot: ['measured', 'guaranteed'] });
  noAi('DM2 en', en.text);
  expect('DM2 is never cached, never indexed, sets no cookie', /no-store/.test(pl.res.headers.get('cache-control') ?? '') && /noindex/.test(pl.res.headers.get('x-robots-tag') ?? '') && /noindex/.test(pl.text) && (pl.res.headers.getSetCookie?.() ?? []).length === 0, `${pl.res.headers.get('cache-control')} / ${pl.res.headers.get('x-robots-tag')}`);
  const own = await check('DM2 with a link from a restaurant: its numbers are used', '/demo/roi?lang=en&customers=2000&attachRate=40&wineSpend=200&margin=50&attachChange=3&spendChange=0&planPrice=390', { has: ['value="2000"', 'assumption: your value (default 1,500 guests)'] });
  expect('a link with numbers: the result is not the default one', !own.text.includes('9,110 zł'), 'default result found');
  const bad = await check('DM2 with unusable values falls back to the defaults and says so', '/demo/roi?lang=en&customers=1e9&margin=-4&__proto__=x&attachRate=abc', { has: ['We used the default instead of these values', '9,110'], hasNot: ['NaN', 'Infinity'] });
  noAi('DM2 bad query', bad.text);
  // the page's own text (the HTML also carries framework data that contains the word "undefined")
  expect('DM2 bad query: no "undefined" or "[object" in the visible text', !/undefined|\[object/.test(visibleText(bad.text)), 'found');
  const sum = await check('DM3 printable summary', '/demo/roi/summary?lang=pl&d=2026-11-06', { has: ['Podsumowanie założeń: kalkulator zwrotu Wine Match', '06.11.2026', 'Użyj Ctrl/Cmd+P', 'To założenia, nie pomiary', 'print:hidden'], hasNot: ['data-print-button'] });
  noAi('DM3', sum.text);
  expect('DM3 never cached and not indexed', /no-store/.test(sum.res.headers.get('cache-control') ?? '') && /noindex/.test(sum.res.headers.get('x-robots-tag') ?? ''), `${sum.res.headers.get('cache-control')} / ${sum.res.headers.get('x-robots-tag')}`);
  // F2: the tour (calculator and demo); the guide and the guest pages only on an instance in demo mode (the guide answers 404 otherwise)
  const tour = await check('DM1 tour in Polish', '/demo/tour?lang=pl', { has: ['Sommelier ma ostatnie słowo', 'Czego nie robimy'] });
  noAi('DM1 pl', tour.text);
  const hubProbe = await fetch(`${base}/demo`);
  await hubProbe.body?.cancel();
  if (hubProbe.status === 200) {
    const hub = await check('DM0 guide (demo mode)', '/demo?lang=en', { has: ['Demo: the invented restaurant Halka', 'data-step="guest"'], hasNot: ['sid='] });
    noAi('DM0', hub.text);
    expect('DM0 is never cached, never indexed, sets no cookie', /no-store/.test(hub.res.headers.get('cache-control') ?? '') && /noindex/.test(hub.res.headers.get('x-robots-tag') ?? '') && (hub.res.headers.getSetCookie?.() ?? []).length === 0, `${hub.res.headers.get('cache-control')} / ${hub.res.headers.get('x-robots-tag')}`);
    for (const href of [...hub.text.matchAll(/\shref="(\/r\/[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))) {
      const page = await check(`guide link ${href}`, href, { has: ['data-demo-ribbon'] });
      noAi(`guest page ${href}`, page.text);
    }
    await check('sign-in is switched off in demo mode', '/admin/login?lang=en', { has: ['read-only'], hasNot: ['type="password"'] });
  } else {
    expect('without demo mode the guide is a 404', hubProbe.status === 404, String(hubProbe.status));
  }
  expect('every request was a GET (and carried the synthetic header)', sent.length > 0 && sent.every((r) => r.method === 'GET'), JSON.stringify(sent.filter((r) => r.method !== 'GET')));
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll showcase smoke checks passed');
  process.exit(failures ? 1 : 0);
}
if (SHOWCASE) {
  try {
    await showcaseSmoke();
  } catch (error) {
    console.log(`FAIL     showcase smoke could not finish: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

if (PRODUCTION) {
  try {
    await productionSmoke();
  } catch (error) {
    console.log(`FAIL     production smoke could not finish: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

// discover ids through the public API
const menu = await json(`/api/v1/public/restaurants/${slug}/menu`);
const dishes = menu.categories.flatMap((c) => c.dishes);
const dish = (name) => dishes.find((d) => d.name === name)?.id;
const duck = dish('Duck breast');
const tartare = dish('Beef tartare');
const risotto = dish('Wild mushroom risotto');
const recs = await json(`/api/v1/dishes/${duck}/recommendations?restaurant=${slug}`);
const wine = recs.items[0].wine.id;
const R = `/r/${slug}`;
// a fixed guest session: every guest link carries `sid` last (spec 2026-10-15-guest-usage-events, R3)
const SID = '5a0be7e5-0000-4000-8000-00000000c0de';
// spec 2026-10-16-how-it-works-explanations (R7, AC10): one name for the sommelier's pairings and the engine's top pick
const OLD_LABELS = ['Sommelier recommendation', 'sommelier recommendation', 'Rekomendacja sommeliera', 'Best match', 'Najlepsze dopasowanie', 'Perfect with your dish', 'Pasuje do Twojego dania', 'Para od sommeliera', 'Every recommendation follows', 'Sommelier pairing available', 'Wine Director’s first choice'];
const plain = dish('Burrata & roasted pumpkin');

await check('root redirects to the restaurant', '/', { has: ['Pick your dish'] });
await check('G0 landing with the menu and the "Whole table" card', R, { has: ['Pick your dish', 'Duck breast', 'Several dishes on the table?', 'Find a bottle for the table', `href="${R}/table?`, 'Wine Director', `${R}/dish/${duck}/wines`, '<details data-explain="landing"', 'How do we pick your wine?', 'No producer pays to be listed.', `href="${R}/how-it-works?`, 'More on how we pick wines'], hasNot: ['Pair a bottle for the table', ' open=""'] });
await check('G0 keeps preferences in dish links', `${R}?serving=glass`, { has: [`${R}/dish/${duck}/wines?serving=glass`] });
await check('G1 dish list', `${R}/menu`, { has: ['Beef tartare', 'Duck breast', 'Sommelier’s pairing', 'One dish', 'Whole table', 'data-explain="menu"', 'What does the seal next to a dish mean?'], hasNot: OLD_LABELS });
await check('G2 redirects to the wines with the whole query', `${R}/dish/${duck}?serving=glass&sheet=filters`, { status: 308, redirect: 'manual', location: `${R}/dish/${duck}/wines?serving=glass&sheet=filters` });
await check('G3 unknown dish', `${R}/dish/00000000-0000-4000-8000-000000000000/wines`, { status: 404 });
await check('G3 recommendations', `${R}/dish/${duck}/wines`, { has: ['Sommelier’s pairing', 'Pinot and sour cherry jus', 'Also good with this dish', 'Savigny', 'Roasted duck breast', 'Quick preferences', 'aria-current="page"', '<details data-explain="wines"', 'Why these wines?', 'shown from 62%', 'Every wine comes from Halka’s list', 'aria-label="Match ', `href="${R}/how-it-works?`, 'More on how we pick wines'], hasNot: ['AI recommendation', 'Powered by AI', ...OLD_LABELS, ' open=""'] });
await check('G3 a dish without a sommelier’s pairing: the engine’s top pick', `${R}/dish/${plain}/wines`, { has: ['Recommended for your dish', 'data-explain="wines"'], hasNot: OLD_LABELS });
await check('G3 quick chip toggles off', `${R}/dish/${duck}/wines?serving=glass&sid=${SID}`, { has: [`href="${R}/dish/${duck}/wines?sid=${SID}"`, `${R}/menu?serving=glass&amp;sid=${SID}`] });
await check('G3 filter: glass', `${R}/dish/${duck}/wines?serving=glass`, { has: ['By the glass', 'Glass 64 zł'], hasNot: ['Bottle 380 zł'] });
await check('G3 filter: budget too low', `${R}/dish/${dish('Dry-aged ribeye, 300 g')}/wines?serving=glass&maxPrice=45`, { has: ['Nothing matches under 45 zł'] });
await check('G4 filters sheet', `${R}/dish/${duck}/wines?sheet=filters`, { has: ['role="dialog"', 'Refine', 'Reset', 'Mood', 'Body', 'data-explain="wines"', 'data-explain="filters"', 'How do the filters work?'] });
await check('G7 wine details', `${R}/wine/${wine}?dish=${duck}`, { has: ['Choose this wine', 'Region', 'Marta Wierzbicka, Wine Director', 'data-explain="wine"', 'What does this score mean?', 'role="img" aria-label="Match '] });
await check('G7 from the table result: no match glass', `${R}/wine/${wine}?table=${tartare},${duck}`, { has: ['data-explain="wine"', 'There is no rating here'], hasNot: ['aria-label="Match '] });
await check('G7 unknown wine', `${R}/wine/00000000-0000-4000-8000-000000000000`, { status: 404 });
// G16, the wine list and the dishes for one wine (spec 2026-11-04-guest-experience-completion, F3, AC17)
await check('G0 has the wine list card', R, { has: ['Starting with the wine?', `href="${R}/wines?`, 'See the wine list'] });
await check('G16 wine list', `${R}/wines`, { has: ['<h1', 'Wine list', 'No. 112', 'Glass 150 ml', 'Bottle 750 ml', 'What does it go with?', `${R}/wine/${wine}/dishes?`, `${R}/wine/${wine}?`, `${R}/wines?styles=red&amp;sid=`], hasNot: ['AI recommendation', 'Powered by AI', ' open=""'] });
await check('G16 wine list filtered by colour: the filters stay open', `${R}/wines?styles=red`, { has: ['Filters · 1', 'open=""', 'Red'] });
await check('G16 wine list: a budget nothing fits is an empty list, not the closest wines', `${R}/wines?maxPrice=1`, { has: ['No wine fits your filters', 'Clear filters'], hasNot: ['What does it go with?'] });
await check('G16 wine list in Polish', `${R}/wines?lang=pl`, { has: ['Karta win', 'Nr 112', 'Z czym smakuje?'] });
await check('G16 unknown restaurant', '/r/no-such-place/wines', { status: 404 });
await check('G7 links to the dishes for the wine', `${R}/wine/${wine}?dish=${duck}`, { has: ['What does this wine go with?', `${R}/wine/${wine}/dishes?`] });
await check('G16 dishes for a wine', `${R}/wine/${wine}/dishes`, { has: ['Goes with', 'Duck breast', 'Sommelier’s pairing', 'data-seal="sommelier"', 'data-explain="wineDishes"', 'How do we choose these dishes?', 'aria-label="Match ', `${R}/wine/${wine}?dish=${duck}&amp;sid=`], hasNot: ['AI recommendation', 'Powered by AI', 'data-pick'] });
await check('G16 dishes for a wine in Polish', `${R}/wine/${wine}/dishes?lang=pl`, { has: ['Pasuje do', 'Para sommeliera', 'Jak dobieramy te dania?'] });
await check('G16 dishes for an unknown wine', `${R}/wine/00000000-0000-4000-8000-000000000000/dishes`, { status: 404 });
await check('G8 confirmation (glass)', `${R}/selected/${wine}?serving=glass&dish=${duck}`, { has: ['Show this to your waiter', 'List no. 112', '1 glass, 150 ml, 64 zł', 'With the duck breast', 'data-explain="selected"', 'What happens next?', 'Choosing a wine is not an order'], hasNot: ['aria-label="Match ', 'The code links this wine'] });
await check('G8 confirmation falls back to bottle', `${R}/selected/${dishes.length && recs.items.find((i) => i.wine.glassPrice === null)?.wine.id}?serving=glass`, { has: ['1 bottle, 750 ml'] });
await check('G5 table selection', `${R}/table`, { has: ['Tick everything your table is ordering', 'Find a bottle for the table', 'Colour and budget', 'data-explain="table"', 'How do we pick one bottle for the table?'] });
await check('G6 table result', `${R}/table/result?dish=${tartare}&dish=${risotto}&dish=${duck}`, { has: ['Recommended for your table', 'Overall match', 'Savigny', '85%', 'Works with all 3 dishes', 'data-explain="tableResult"', 'How is the overall match worked out?', 'we also suggest a glass for each dish'] });
// spec 2026-10-16-whole-table-waiter-path, phase 3: "n of m" on G6 and a relaxed budget instead of an empty screen (AC3, AC15)
const SIX = ['Baltic herring', 'Seared scallops', 'Pike-perch', 'Salt-baked celeriac', 'Dry-aged ribeye, 300 g', 'Venison loin'].map(dish).join(',');
const FOUR = [tartare, risotto, duck, dish('Pike-perch')].join(',');
await check('G6 six dishes: Radikon works with 5 of 6', `${R}/table/result?dishes=${SIX}`, { has: ['Slatnik', 'Works with 5 of 6 dishes, less so with: Venison loin.'] });
await check('G6 six dishes in Polish', `${R}/table/result?dishes=${SIX}&lang=pl`, { has: ['Pasuje do 5 z 6 dań, słabiej do: Comber z jelenia.', 'Jak liczymy dopasowanie ogółem?'] });
await check('G6 red up to 200 zł: the budget notice, not an empty screen', `${R}/table/result?dishes=${FOUR}&styles=red&maxPrice=200`, { has: ['Nothing matches under 200 zł. These are the closest options.', 'Works with'], hasNot: ['No bottle fits these filters'] });
await check('G6 up to 150 zł: the budget notice', `${R}/table/result?dishes=${FOUR}&maxPrice=150`, { has: ['Nothing matches under 150 zł.'], hasNot: ['No bottle fits these filters'] });
await check('G6 table with one dish', `${R}/table/result?dish=${duck}`, { has: ['Add at least two dishes'] });
// E08 F4: the quantity only after a chosen number of people (no default, Q4); `people` travels to G7 and G8
await check('G6 without people: no quantity, the people links', `${R}/table/result?dishes=${SIX}`, { has: ['How many people are drinking wine?', 'aria-label="6 people"', 'Choose how many people are drinking'], hasNot: ['data-table-quantity'] });
await check('G6 for 6 people: 3 bottles', `${R}/table/result?dishes=${SIX}&people=6`, { has: ['For 6 people: 3 bottles · 960', 'people=6'] });
await check('G6 for 6 people in Polish', `${R}/table/result?dishes=${SIX}&people=6&lang=pl`, { has: ['Dla 6 osób: 3 butelki · 960', 'Ile osób pije wino?'] });
await check('G5 asks how many people', `${R}/table?people=4`, { has: ['How many people are drinking wine?', 'name="people"'] });
await check('G9 staff lookup', `${R}/staff?dish=${duck}`, { has: ['Say:', 'Sommelier’s pairing · first choice', 'no. 112', 'data-explain="staff"', 'Why this order?'], hasNot: OLD_LABELS });
// spec 2026-10-16-whole-table-waiter-path, phase 2: the waiter's whole table, G11 (R5–R7, R11, AC7–AC11). The smoke test is
// synthetic traffic, so no recommendation code is issued: the code slot says so instead
await check('G11 waiter whole table: the form without an answer', `${R}/staff/table`, { has: ['Whole table', 'Show the bottle', `action="${R}/staff/table" method="get"`, 'href="#table-cat-mains"', 'min-h-12', '(paired separately)', 'data-explain="staffTable"', 'How is the table bottle chosen?', 'at least 70%'], hasNot: ['data-staff-table-result', ' AI ', ' open=""'] });
await check('G11 six dishes: the bottle to say, n of m, alternatives', `${R}/staff/table?dishes=${SIX}`, { has: ['This bottle: No. 109 Radikon Slatnik.', 'Works with 5 of 6 dishes, less so with: Venison loin.', 'Choose this one', ' of 6 · ', 'data-recommendation-code="none"', 'Change the table', 'New table'], hasNot: ['Say:'] });
await check('G11 two dishes by repeated dish=: works with', `${R}/staff/table?dish=${tartare}&dish=${duck}`, { has: ['This bottle:', 'Works with'] });
await check('G11 in Polish', `${R}/staff/table?dishes=${SIX}&lang=pl`, { has: ['Ta butelka: nr 109 Radikon Slatnik.', 'Pasuje do 5 z 6 dań, słabiej do: Comber z jelenia.', 'Wybierz tę', 'name="lang" value="pl"'] });
await check('G11 one dish: tick at least two', `${R}/staff/table?dish=${duck}`, { has: ['Tick at least two dishes.'], hasNot: ['data-staff-table-result'] });
await check('G11 for 6 people: the quantity under the bottle', `${R}/staff/table?dishes=${SIX}&people=6`, { has: ['This bottle: No. 109 Radikon Slatnik.', 'For 6 people: 3 bottles · 960'] });
await check('G11 without people: no quantity', `${R}/staff/table?dishes=${SIX}`, { has: ['How many people are drinking wine?'], hasNot: ['data-table-quantity'] });
await check('G11 red up to 200 zł: the budget notice and an answer', `${R}/staff/table?dishes=${FOUR}&styles=red&maxPrice=200`, { has: ['Nothing matches under 200 zł', 'This bottle:'] });
await check('G11 links and form carry the staff session', `${R}/staff/table?dishes=${FOUR}&sid=${SID}`, { has: [`name="sid" value="${SID}"`, `${R}/staff?sid=${SID}`, `&amp;sid=${SID}`] });
await check('G9 switches to the whole table', `${R}/staff?dish=${duck}&sid=${SID}`, { has: [`href="${R}/staff/table?sid=${SID}"`, 'Whole table', 'One dish'] });
await check('G11 unknown restaurant', '/r/no-such-place/staff/table', { status: 404 });
// E09 F2 (spec 2026-10-16-recommendation-code): "Order from a code" on G9 — GET only, the smoke never marks a code
await check('G9 code form', `${R}/staff?sid=${SID}`, { has: ['data-staff-code', 'Order from a code', `action="${R}/staff" method="get"`, 'name="code"', '“Order from a code” marks the guest’s wine as ordered'], hasNot: ['data-code-card', 'role="status"'] });
await check('G9 unknown code: one "not found" sentence, 200', `${R}/staff?code=AAA&sid=${SID}`, { has: ['There is no code AAA today in this restaurant.'], hasNot: ['data-code-card'] });
await check('G9 malformed code in Polish', `${R}/staff?code=AAA&lang=pl`, { has: ['Nie ma dziś kodu AAA w tej restauracji.', 'Zamówienie z kodu'], hasNot: ['data-code-card'] });
// spec 2026-10-16-how-it-works-explanations, phase 2 (R9, AC12): the "How we pick your wine" page (G12)
await check('G12 how we pick your wine', `${R}/how-it-works?sid=${SID}`, { has: ['<h1', 'How we pick your wine</h1>', 'The sommelier has the last word', 'Pairing rules', 'shown from 62%', 'pinot noir with duck', 'No producer pays to be listed.', `href="${R}?sid=${SID}"`, 'Back to the menu'], hasNot: [' AI ', 'engine', 'algorithm', ...OLD_LABELS] });
await check('G12 in Polish keeps the language in the way back', `${R}/how-it-works?lang=pl`, { has: ['<html lang="pl"', 'Jak dobieramy wino</h1>', 'Sommelier ma ostatnie słowo', 'Zasady łączenia wina z jedzeniem', `href="${R}?lang=pl&amp;sid=`, 'Wróć do menu'], hasNot: ['silnik', 'algorytm', 'How we pick your wine</h1>'] });
await check('G12 unknown restaurant', '/r/no-such-place/how-it-works', { status: 404 });
await check('G12 in Polish from G3: the footer links to it', `${R}/dish/${duck}/wines?lang=pl`, { has: ['Więcej o doborze win', `href="${R}/how-it-works?lang=pl&amp;sid=`] });
// --- Polish interface (spec 2026-10-15-polish-language): language from the browser, `?lang` wins, the API stays English
const PL = { 'accept-language': 'pl-PL,pl;q=0.9' };
await check('G0 in Polish from Accept-Language', R, { headers: PL, has: ['<html lang="pl"', 'Wybierz danie', 'Pokażemy wina z naszej karty, które do niego pasują.', 'Kilka dań na stole?', 'Dobierz butelkę do stołu', `${R}?lang=en`], hasNot: ['Pick your dish', 'Dobierz butelkę do stolika'] });
await check('G0 in English without Accept-Language', R, { has: ['<html lang="en"', 'Pick your dish'], hasNot: ['Wybierz danie'] });
await check('G0 in English for an English browser', R, { headers: { 'accept-language': 'en-GB' }, has: ['Pick your dish'] });
await check('G0 links do not carry a language from the browser', `${R}?sid=${SID}`, { headers: PL, has: [`href="${R}/dish/${duck}/wines?sid=${SID}"`], hasNot: [`${R}/dish/${duck}/wines?lang=`] });
// E02 phase 1: the anonymous session travels in every guest link and form, never in a cookie
const g0 = await check('G0 without sid starts a session: its links carry a new sid, "For staff" none', R, { has: ['sid='], hasNot: [`${R}/staff?sid=`] });
expect('G0 sets no cookie', !g0.res.headers.get('set-cookie'));
await check('G0 with a session keeps it in the language switch', `${R}?sid=${SID}`, { has: [`?lang=pl&amp;sid=${SID}`, `${R}/table?sid=${SID}`] });
await check('G7 with sid: 200, the form carries the session', `${R}/wine/${wine}?dish=${duck}&sid=${SID}`, { has: [`name="sid" value="${SID}"`] });
await check('G5 form carries the session', `${R}/table?sid=${SID}`, { has: [`name="sid" value="${SID}"`] });
await check('G9 links and form carry the staff session', `${R}/staff?sid=${SID}`, { has: [`name="sid" value="${SID}"`, `sid=${SID}`] });
// (the router payload repeats the requested URL, so only the links are checked)
await check('a malformed sid is replaced, not an error', `${R}/menu?sid=NOT-A-UUID`, { has: ['sid='], hasNot: ['href="/r/halka/menu?sid=NOT-A-UUID', 'sid=NOT-A-UUID" ', '&amp;sid=NOT-A-UUID'] });
await check('G0 ?lang=en wins over a Polish browser and travels in the links', `${R}?lang=en`, { headers: PL, has: ['<html lang="en"', 'Pick your dish', `${R}/dish/${duck}/wines?lang=en`, `${R}/table?lang=en`, `${R}/staff?lang=en`, 'aria-current="true"'], hasNot: ['Wybierz danie'] });
await check('G3 in Polish: engine reason translated, sommelier note in Polish', `${R}/dish/${duck}/wines`, { headers: PL, has: ['<html lang="pl"', 'Para sommeliera', 'Skąd te wina?', 'pokazujemy je od 62%', 'aria-label="Dopasowanie ', 'Pinot noir i sos wiśniowy', 'Też pasuje do tego dania', 'Świeża kwasowość równoważy bogactwo potrawy', 'Na kieliszki', 'Więcej…', 'Czerwone', 'Kieliszek 64\u00a0zł', 'dopasowanie'], hasNot: ['Also good with this dish', 'AI', ...OLD_LABELS] });
await check('G3 ?lang=pl without a header', `${R}/dish/${duck}/wines?lang=pl&serving=glass`, { has: ['Para sommeliera', `${R}/menu?serving=glass&amp;lang=pl`] });
await check('G3 in Polish, a dish without a sommelier’s pairing', `${R}/dish/${plain}/wines?lang=pl`, { has: ['Polecane do Twojego dania', 'data-explain="wines"'], hasNot: OLD_LABELS });
await check('G3 budget notice in Polish', `${R}/dish/${dish('Dry-aged ribeye, 300 g')}/wines?serving=glass&maxPrice=45`, { headers: PL, has: ['Nic nie mieści się w budżecie do 45\u00a0zł'] });
await check('G5 in Polish keeps an explicit language in the form', `${R}/table?lang=pl`, { has: ['Dania główne', 'Znajdź butelkę dla stolika', 'name="lang" value="pl"'] });
await check('G7 in Polish keeps an explicit language in the form', `${R}/wine/${wine}?dish=${duck}&lang=pl`, { has: ['Wybierz to wino', 'name="lang" value="pl"', 'Marta Wierzbicka, Wine Director'] });
await check('G8 in Polish', `${R}/selected/${wine}?serving=glass&dish=${duck}`, { headers: PL, has: ['Pokaż to kelnerowi.', '1 kieliszek, 150 ml, 64\u00a0zł', 'Co dalej?', 'Wybór wina nie jest zamówieniem'] });
await check('unknown restaurant in Polish', '/r/nope', { status: 404, headers: PL, has: ['To menu jest niedostępne'] });
// --- bilingual content (spec 2026-10-15-bilingual-content): Polish content, English with ?lang=en, the API keeps the base
await check('AC1 G0 in Polish: Polish dish names and descriptions, Warszawa', `${R}?lang=pl`, { has: ['Pierś z kaczki', 'Tatar wołowy', 'Śledź bałtycki', 'Sernik pieczony', 'Siekana ręcznie polędwica', 'Warszawa'], hasNot: ['Duck breast', 'Baltic herring', 'Warsaw<'] });
await check('AC1 G1 menu in Polish', `${R}/menu`, { headers: PL, has: ['Pierś z kaczki', 'Comber z jelenia'], hasNot: ['Duck breast'] });
await check('AC1 G3 duck in Polish: Polish note and wine region', `${R}/dish/${duck}/wines?lang=pl`, { has: ['Pierś z kaczki', 'Pinot noir i sos wiśniowy — nasze firmowe połączenie.', 'Burgundia'], hasNot: ['Pinot and sour cherry jus', 'Burgundy'] });
await check('AC1 G7 wine in Polish: tasting note, region and country', `${R}/wine/${wine}?dish=${duck}&lang=pl`, { has: ['Czerwone owoce, runo leśne', 'Francja'], hasNot: ['forest floor'] });
await check('AC1 G6 table in Polish', `${R}/table/result?dish=${tartare}&dish=${risotto}&dish=${duck}&lang=pl`, { has: ['Pierś z kaczki', 'Tatar wołowy'] });
await check('AC1 G9 staff in Polish', `${R}/staff?dish=${duck}&lang=pl`, { has: ['Pierś z kaczki'] });
await check('AC1 ?lang=en: English content even for a Polish browser', `${R}/dish/${duck}/wines?lang=en`, { headers: PL, has: ['Duck breast', 'Pinot and sour cherry jus', 'Burgundy'], hasNot: ['Pierś z kaczki'] });
await check('AC1 G0 ?lang=en: Warsaw', `${R}?lang=en`, { headers: PL, has: ['Warsaw', 'Duck breast'], hasNot: ['Warszawa', 'Pierś z kaczki'] });
for (const [name, path] of [['G0', R], ['G3', `${R}/dish/${duck}/wines`], ['G5', `${R}/table`], ['G7', `${R}/wine/${wine}?dish=${duck}`]]) {
  await check(`AC2 ${name} has the "Polski / English" switch at the top`, path, { has: ['aria-label="Polski"', 'aria-label="English"', '>Polski<', '>English<', '>PL<', '>EN<'] });
}
await check('AC2 A0 sign-in has the "Polski / English" switch', '/admin/login', { cookie: '', has: ['aria-label="Polski"', 'aria-label="English"', '>Polski<', '>English<'] });
const apiMenuPl = await (await fetch(`${base}/api/v1/public/restaurants/${slug}/menu?lang=pl`, { headers: PL })).text();
expect('AC6 API menu keeps the base (English) names with a Polish browser and ?lang=pl', apiMenuPl.includes('Duck breast') && apiMenuPl.includes('Beef tartare') && !apiMenuPl.includes('Pierś z kaczki') && !apiMenuPl.includes('Warszawa'), apiMenuPl.slice(0, 200));

const apiPl = await (await fetch(`${base}/api/v1/dishes/${duck}/recommendations?restaurant=${slug}`, { headers: PL })).json();
expect('API recommendations stay English with a Polish browser', JSON.stringify(apiPl.items.map((i) => i.why)) === JSON.stringify(recs.items.map((i) => i.why)) && apiPl.items.some((i) => /^[A-Z][a-z]/.test(i.why) && !/[ąęłśżź]/.test(i.why)), JSON.stringify(apiPl.items.map((i) => i.why)));

await check('unknown restaurant', '/r/nope', { status: 404 });
await check('unknown restaurant (menu)', '/r/nope/menu', { status: 404 });

await check('API recommendations', `/api/v1/dishes/${duck}/recommendations?restaurant=${slug}&serving=glass`, { has: ['sommelier_primary', 'engineVersion'] });
await check('API recommendations without restaurant', `/api/v1/dishes/${duck}/recommendations`, { status: 422, has: ['validation_failed'] });
await check('API recommendations unknown restaurant', `/api/v1/dishes/${duck}/recommendations?restaurant=nope`, { status: 404 });
await check('API menu', `/api/v1/public/restaurants/${slug}/menu`, { has: ['Starters', 'hasSommelierPairing'] });
await check('API menu unknown restaurant', '/api/v1/public/restaurants/nope/menu', { status: 404 });
const t = await check('API table', '/api/v1/recommendations/table', { method: 'POST', body: { restaurantSlug: slug, dishIds: [tartare, risotto, duck] }, has: ['"overall":85', 'perDish'] });
await check('API table with one dish', '/api/v1/recommendations/table', { method: 'POST', body: { restaurantSlug: slug, dishIds: [duck] }, status: 422, has: ['validation_failed'] });
await check('API table with bad body', '/api/v1/recommendations/table', { method: 'POST', body: { dishIds: 'x' }, status: 422 });
await check('API table unknown restaurant', '/api/v1/recommendations/table', { method: 'POST', body: { restaurantSlug: 'nope', dishIds: [tartare, duck] }, status: 404 });
void t;

const A = `/admin/${slug}`;

// --- authentication (Phase 4)
const bad = await apiLogin(EMAIL, 'definitely-wrong-password');
const unknown = await apiLogin('nobody@example.com', 'definitely-wrong-password');
expect('login with a wrong password: 401 and a generic message', bad.res.status === 401 && bad.body.error?.code === 'invalid_credentials', `status ${bad.res.status} ${bad.text}`);
expect('login with an unknown e-mail gives the identical answer (no account enumeration)', unknown.res.status === 401 && unknown.text === bad.text, `${unknown.text} vs ${bad.text}`);
const login = await apiLogin(EMAIL, PASSWORD);
expect('login: 200 with the user, restaurants and a CSRF token', login.res.status === 200 && login.body.user?.email === EMAIL && login.body.memberships?.[0]?.restaurantSlug === slug && login.body.csrfToken?.length >= 40, `status ${login.res.status} ${login.text.slice(0, 160)}`);
const sc = login.setCookie.join(' | ');
expect('session cookie is httpOnly and SameSite=Lax, and does not contain the CSRF token', /wm_session=/.test(sc) && /HttpOnly/i.test(sc) && /SameSite=Lax/i.test(sc) && !sc.includes(login.body.csrfToken), sc);
SESSION = login.cookie;
const CSRF = login.body.csrfToken;
const write = (extra = {}) => ({ 'x-csrf-token': CSRF, cookie: SESSION, ...extra });

await check('no session: /admin goes to the sign-in page', '/admin', { cookie: '', redirect: 'manual', status: 307, location: '/admin/login' });
await check('no session: the dashboard goes to sign-in and remembers where you were', `/admin/${slug}`, { cookie: '', redirect: 'manual', status: 307, location: `/admin/login?next=${encodeURIComponent(`/admin/${slug}`)}` });
for (const path of [`/menu`, `/wines`, `/review`, `/opportunities`, `/publish`, `/pairings/${duck}`, `/menu/${duck}`]) {
  await check(`no session: ${path} is not reachable and sign-in remembers it`, `/admin/${slug}${path}`, { cookie: '', redirect: 'manual', status: 307, location: `/admin/login?next=${encodeURIComponent(`/admin/${slug}${path}`)}` });
}
await check('sign-in page', '/admin/login', { cookie: '', has: ['Sign in', 'Work e-mail', 'Password'] });
await check('sign-in page ignores a foreign "next" address (no hidden field)', '/admin/login?next=https://evil.example/phish', { cookie: '', has: ['Sign in'], hasNot: ['name="next"'] });
await check('sign-in page keeps a dashboard "next" address', `/admin/login?next=${encodeURIComponent(`/admin/${slug}/review`)}`, { cookie: '', has: ['name="next"'] });
await check('sign-in page shows one generic message', '/admin/login?error=invalid_credentials', { cookie: '', has: ['incorrect, or the account is temporarily locked'] });
await check('no session: API me', '/api/v1/auth/me', { status: 401, has: ['unauthenticated'] });
await check('no session: API list pairings', `/api/v1/restaurants/${slug}/pairings`, { status: 401 });
await check('no session: API change a wine', `/api/v1/wines/${wine}?restaurant=${slug}`, { method: 'PATCH', body: { active: false }, status: 401 });
await check('API me with a session', '/api/v1/auth/me', { cookie: SESSION, has: ['csrfToken', slug] });

const hdrRes = await fetch(`${base}/admin/login`);
await hdrRes.body?.cancel();
const hdr = hdrRes.headers;
expect('dashboard responses are never cached or framed', /no-store/.test(hdr.get('cache-control') ?? '') && hdr.get('x-frame-options') === 'DENY', `${hdr.get('cache-control')} / ${hdr.get('x-frame-options')}`);
expect('every response has nosniff', (await fetch(`${base}/r/${slug}`)).headers.get('x-content-type-options') === 'nosniff');

const wineUrl = `/api/v1/wines/${wine}?restaurant=${slug}`;
await check('write without the CSRF token is refused', wineUrl, { method: 'PATCH', body: { active: false }, cookie: SESSION, status: 403, has: ['csrf'] });
await check('write with a wrong CSRF token is refused', wineUrl, { method: 'PATCH', body: { active: false }, cookie: SESSION, headers: { 'x-csrf-token': 'x'.repeat(43) }, status: 403, has: ['csrf'] });
await check('write from another origin is refused', wineUrl, { method: 'PATCH', body: { active: false }, headers: write({ origin: 'https://evil.example' }), status: 403, has: ['csrf'] });
await check('write flagged cross-site by the browser is refused', wineUrl, { method: 'PATCH', body: { active: false }, headers: write({ 'sec-fetch-site': 'cross-site' }), status: 403 });
await check('hide a wine through the API', wineUrl, { method: 'PATCH', body: { active: false }, headers: write(), has: ['"active":false'] });
await check('show it again', wineUrl, { method: 'PATCH', body: { active: true }, headers: write(), has: ['"active":true'] });
await check('wine API validates the body', wineUrl, { method: 'PATCH', body: { active: 'yes' }, headers: write(), status: 422 });

const approved = await (await fetch(`${base}/api/v1/restaurants/${slug}/pairings?dishId=${duck}&status=approved`, { headers: { cookie: SESSION } })).json();
const target = approved.data?.[0];
expect('API lists current pairings with their versions', Array.isArray(approved.data) && approved.data.length === 2 && Number.isInteger(target?.version), JSON.stringify(approved).slice(0, 200));
const pUrl = `/api/v1/pairings/${target.id}?restaurant=${slug}`;
await check('changing a pairing requires If-Match', pUrl, { method: 'PATCH', body: { comment: 'x' }, headers: write(), status: 428 });
await check('a stale version is a conflict', pUrl, { method: 'PATCH', body: { comment: 'x' }, headers: write({ 'if-match': '"999"' }), status: 409, has: ['version_conflict'] });
await check('a malformed If-Match is refused', pUrl, { method: 'PATCH', body: { comment: 'x' }, headers: write({ 'if-match': 'banana' }), status: 400 });
await check('one change per request', pUrl, { method: 'PATCH', body: { comment: 'x', role: 'primary' }, headers: write({ 'if-match': `"${target.version}"` }), status: 422 });
await check('unknown status is refused', pUrl, { method: 'PATCH', body: { status: 'banana' }, headers: write({ 'if-match': `"${target.version}"` }), status: 422 });
await check('a note over 140 characters is refused', pUrl, { method: 'PATCH', body: { comment: 'x'.repeat(141) }, headers: write({ 'if-match': `"${target.version}"` }), status: 422, has: ['comment_too_long'] });
// an engine suggestion (not one of the sommelier's own pairings) cannot be deleted, only rejected
const engine = (await (await fetch(`${base}/api/v1/restaurants/${slug}/pairings?dishId=${duck}&status=suggested`, { headers: { cookie: SESSION } })).json()).data?.find((p) => p.source === 'engine');
await check('deleting an engine pairing is refused', `/api/v1/pairings/${engine.id}?restaurant=${slug}`, { method: 'DELETE', headers: write({ 'if-match': `"${engine.version}"` }), status: 422, has: ['only_manual_pairings_can_be_deleted'] });
await check('unknown pairing', `/api/v1/pairings/00000000-0000-4000-8000-000000000000?restaurant=${slug}`, { method: 'PATCH', body: { comment: 'x' }, headers: write({ 'if-match': '"1"' }), status: 404 });
await check('bulk decision needs a valid action', `/api/v1/restaurants/${slug}/pairings/bulk-decision`, { method: 'POST', body: { action: 'delete_everything' }, headers: write(), status: 422 });
await check('publish without changes of this kind is allowed only when something is pending', `/api/v1/restaurants/${slug}/publish`, { method: 'POST', headers: { 'x-csrf-token': 'wrong', cookie: SESSION }, status: 403 });

// the general manager: runs the business, does not decide pairings
const gm = await apiLogin('tomasz@halka.pl', PASSWORD);
const GM = gm.cookie;
expect('the general manager can sign in', gm.res.status === 200 && gm.body.memberships?.[0]?.role === 'manager', gm.text.slice(0, 120));
const gmw = { 'x-csrf-token': gm.body.csrfToken, cookie: GM };
await check('GM sees the pairing screen as view-only', `/admin/${slug}/pairings/${duck}`, { cookie: GM, has: ['View only', 'What guests see now'], hasNot: ['Set role', 'Add your own pairing', 'Approve all'] });
await check('GM sees the review queue without approve buttons', `/admin/${slug}/review`, { cookie: GM, has: ['View only'], hasNot: ['Approve all'] });
await check('GM sees the opportunities without buttons', `/admin/${slug}/opportunities`, { cookie: GM, has: ['View only', '>Opportunity<', 'Current pairings:'], hasNot: ['Add to suggestions', '>Ignore<'] });
await check('GM cannot change a pairing through the API', pUrl, { method: 'PATCH', body: { comment: 'x' }, headers: { ...gmw, 'if-match': `"${target.version}"` }, status: 403, has: ['forbidden'] });
await check('GM cannot bulk-approve', `/api/v1/restaurants/${slug}/pairings/bulk-decision`, { method: 'POST', body: { action: 'approve_all' }, headers: gmw, status: 403 });
await check('GM can read pairings', `/api/v1/restaurants/${slug}/pairings`, { cookie: GM, has: ['"data"'] });
await check('GM can hide and show wines', wineUrl, { method: 'PATCH', body: { active: true }, headers: gmw, has: ['"active":true'] });
// catalog field editing (spec 2026-11-16-catalog-field-editing, C1): A3 and A5 carry the plain forms, the details route needs If-Match
await check('A3 has the Details form with the base-text hint and the version field', `/admin/${slug}/menu/${duck}`, { cookie: GM, has: ['id="dish-name"', 'id="dish-price"', 'This is the base text. Translations are below.', 'name="version"', 'Save changes'] });
await check('A5 has the Listing form with the glass switch and the glass price', `/admin/${slug}/wines/${wine}`, { cookie: GM, has: ['id="wine-producer"', 'name="pouredByGlass"', 'id="wine-glassPrice"', 'Save changes'] });
await check('the details route needs If-Match (428)', `/api/v1/dishes/${duck}/details?restaurant=${slug}`, { method: 'PATCH', headers: gmw, body: { price: 112 }, status: 428 });
await check('GM sees the publish screen with a working button', `/admin/${slug}/publish`, { cookie: GM, has: ['Publish changes'], hasNot: ['Your role cannot publish'] });
await check('a session of one user does not open another restaurant', `/admin/nope`, { cookie: GM, status: 403 });

// --- team (E12 F1, A15): the general manager manages it, the Wine Director does not
await check('GM sees A15 Team with the people of the restaurant', `/admin/${slug}/team`, { cookie: GM, has: ['Team', 'Marta Wierzbicka', 'Tomasz Lis', 'Save role'], hasNot: ['scrypt'] });
await check('the Wine Director has no access to A15 Team', `/admin/${slug}/team`, { status: 403 });
await check('GM reads the team over the API', `/api/v1/restaurants/${slug}/team`, { cookie: GM, has: ['"members"', '"version"'], hasNot: ['password'] });
await check('the Wine Director cannot read the team over the API', `/api/v1/restaurants/${slug}/team`, { cookie: SESSION, status: 403 });
await check('no session: A15 Team goes to sign-in', `/admin/${slug}/team`, { cookie: '', redirect: 'manual', status: 307, location: '/admin/login' });

// --- invitations (E12 F2): A15 invites and lists, A17 accepts; a dead link is one 404 page. The smoke makes one invitation and cancels it again.
const invUrl = `/api/v1/restaurants/${slug}/invitations`;
await check('GM sees the invite form and the pending list on A15', `/admin/${slug}/team`, { cookie: GM, has: ['Invite someone', 'Create invitation link', 'Pending invitations'], hasNot: ['accept?token='] });
const made = await check('GM invites a Wine Director over the API and gets the link once', invUrl, { method: 'POST', body: { email: 'smoke-invite@smoke.example', role: 'sommelier' }, headers: gmw, status: 201, has: ['/admin/accept?token='] });
const madeBody = JSON.parse(made.text || '{}');
await check('the invitation list shows the address and never the link', invUrl, { cookie: GM, has: ['smoke-invite@smoke.example'], hasNot: ['accept?token=', '"token"'] });
await check('GM cannot invite a manager', invUrl, { method: 'POST', body: { email: 'smoke-manager@smoke.example', role: 'manager' }, headers: gmw, status: 403, has: ['team_hierarchy'] });
await check('the Wine Director cannot read the invitations', invUrl, { cookie: SESSION, status: 403 });
await check('the link opens the accept page A17 without signing in', new URL(madeBody.link ?? 'http://x/').pathname + new URL(madeBody.link ?? 'http://x/').search, { cookie: '', has: ['Join the team', 'smoke-invite@smoke.example', 'Create account and join'] });
await check('GM cancels the invitation', `${invUrl}/${madeBody.id}`, { method: 'DELETE', headers: gmw, status: 204 });
await check('a cancelled link is the one "not valid" page', new URL(madeBody.link ?? 'http://x/').pathname + new URL(madeBody.link ?? 'http://x/').search, { cookie: '', status: 404, has: ['This link is not valid any more'] });
await check('an unknown link is the same page', '/admin/accept?token=smoke-not-a-real-link-0000', { cookie: '', status: 404, has: ['This link is not valid any more'] });
await check('no token is a 404 too', '/admin/accept', { cookie: '', status: 404 });

// --- restaurant's picks (spec 2026-11-18-restaurant-picks): A27 and its routes. Reads and refusals only, no pick is ever set.
const picksPath = `/admin/${slug}/picks`;
await check('A27 picks: the General Manager gets the working screen', picksPath, { cookie: GM, has: ['<title>Restaurant’s picks | Wine Match dashboard</title>', '>Restaurant’s picks</h1>', 'How picks work', 'Search wines'], hasNot: ['View only', 'Only the owner and the general manager change the picks.'] });
await check('A27 picks: the Wine Director gets it view-only', picksPath, { has: ['>Restaurant’s picks</h1>', 'View only', 'Only the owner and the general manager change the picks.'] });
await check('A27 picks: no session goes to sign-in', picksPath, { cookie: '', redirect: 'manual', status: 307, location: `/admin/login?next=${encodeURIComponent(picksPath)}` });
const picksApi = `/api/v1/restaurants/${slug}/picks`;
const picksRead = await check('picks API: the General Manager reads the set', picksApi, { cookie: GM, has: ['"version"', '"max"', '"picks"'] });
const picksBody = JSON.parse(picksRead.text || '{}');
expect('picks API has the documented shape (version, max, picks list) and an ETag', typeof picksBody.version === 'string' && Number.isInteger(picksBody.max) && Array.isArray(picksBody.picks) && (picksRead.res.headers.get('etag') ?? '') === `"${picksBody.version}"`, picksRead.text.slice(0, 200));
await check('picks API: no session is 401', picksApi, { cookie: '', status: 401 });
await check('picks API: no session cannot mark a wine (401)', `/api/v1/wines/${wine}/pick?restaurant=${slug}`, { method: 'PUT', body: { on: true }, cookie: '', status: 401 });
await check('picks API: marking a wine without the CSRF token is refused (403), nothing is saved', `/api/v1/wines/${wine}/pick?restaurant=${slug}`, { method: 'PUT', body: { on: true }, cookie: GM, status: 403, has: ['csrf'] });
await check('picks API: the set is unchanged after the refusal', picksApi, { cookie: GM, has: [`"version":"${picksBody.version}"`] });

// --- adding a dish or a wine by hand (spec 2026-11-16-catalog-field-editing, C3): A32 forms, GET only (nothing is created)
for (const [who, cookie] of [['the Wine Director', SESSION], ['the General Manager', GM]]) {
  await check(`A32 ${who} gets the Add dish form`, `${A}/menu/new`, { cookie, has: ['id="dish-name"', 'id="dish-price"', 'New dish', 'Add dish'] });
  await check(`A32 ${who} gets the Add wine form`, `${A}/wines/new`, { cookie, has: ['id="wine-producer"', 'id="wine-style"', 'New wine', 'Add wine'] });
}
for (const path of ['/menu/new', '/wines/new']) {
  await check(`no session: A32 ${path} goes to sign-in`, `${A}${path}`, { cookie: '', redirect: 'manual', status: 307, location: `/admin/login?next=${encodeURIComponent(`${A}${path}`)}` });
}

// --- hiding a dish from guests (spec 2026-11-16-catalog-field-editing, C2): the A3 button and the status route, reads only
await check('A3 shows "Hide from guests" to a role with catalog.edit', `${A}/menu/${duck}`, { has: ['Hide from guests'], hasNot: ['Show to guests'] });
await check('A3 shows it to the General Manager too', `${A}/menu/${duck}`, { cookie: GM, has: ['Hide from guests'] });
const vis = await check('visibility API: reads the status of a dish', `/api/v1/dishes/${duck}/visibility?restaurant=${slug}`, { cookie: SESSION, has: [`"id":"${duck}"`, '"status":"published"'] });
expect('visibility API sends the version as an ETag', /^"[^"]+"$/.test(vis.res.headers.get('etag') ?? ''), vis.res.headers.get('etag'));
await check('visibility API: no session is 401', `/api/v1/dishes/${duck}/visibility?restaurant=${slug}`, { cookie: '', status: 401 });
await check('visibility API: hiding without the CSRF token is refused (403)', `/api/v1/dishes/${duck}/visibility?restaurant=${slug}`, { method: 'POST', body: { hidden: true }, cookie: SESSION, status: 403, has: ['csrf'] });
await check('the dish is still published for guests after the refusal', `/api/v1/public/restaurants/${slug}/menu`, { cookie: '', has: [duck] });

// --- public recommendations carry the restaurant's pick flag (spec 2026-11-18-restaurant-picks, R15)
expect('API recommendations: every item has a boolean restaurantPick', recs.items.length > 0 && recs.items.every((i) => typeof i.restaurantPick === 'boolean'), JSON.stringify(recs.items.map((i) => i.restaurantPick)));

// --- import, QR and setup (Phase 5). Nothing here changes the catalog: every import is cancelled.
for (const path of ['/import/menu', '/import/wines', '/import/sales', '/setup', '/qr']) {
  await check(`no session: ${path} is not reachable`, `/admin/${slug}${path}`, { cookie: '', redirect: 'manual', status: 307, location: '/admin/login' });
}
await check('no session: QR API', `/api/v1/restaurants/${slug}/qr`, { cookie: '', status: 401 });
await check('no session: import upload', `/api/v1/imports/menu?restaurant=${slug}`, { method: 'POST', cookie: '', status: 401 });
await check('no session: sales upload', `/api/v1/imports/sales?restaurant=${slug}`, { method: 'POST', cookie: '', status: 401 });
await check('A8 import menu: upload step', `${A}/import/menu`, { has: ['Upload and check', 'Download a sample CSV', 'Category, Name, Description, Price', 'Nothing is saved until you confirm'] });
await check('A9 import wines: upload step', `${A}/import/wines`, { has: ['Upload and check', 'Producer, Wine, Vintage, Region, Grape, Style, Glass price, Bottle price'] });
// A13 (spec 2026-10-15-pos-sales-import-attach-rate): GET only, nothing is uploaded
await check('A13 import sales: upload step', `${A}/import/sales`, { has: ['Import sales', 'Upload and check', 'Use the business day column, not a time stamp', 'How is the file counted?', '/api/v1/import-samples/sales'] });
// phase 2: the Wine Attach Rate card under the upload step, a GET form; the values depend on the imported sales
await check('A13 Wine Attach Rate card', `${A}/import/sales`, { has: ['data-wine-attach-rate', 'id="wine-attach-rate"', 'name="from"', 'name="to"', 'Checks with food that also had wine'] });
await check('A13 Wine Attach Rate of a chosen period', `${A}/import/sales?from=2026-01-01&to=2026-01-31`, { has: ['data-wine-attach-rate', 'value="2026-01-01"', 'value="2026-01-31"'], hasNot: ['This period cannot be shown'] });
await check('A13 Wine Attach Rate: a period ending before it starts is refused in the card', `${A}/import/sales?from=2026-02-01&to=2026-01-31`, { has: ['This period cannot be shown', 'role="alert"'] });
await check('A10 setup', `${A}/setup`, { has: ['Checklist', 'Restaurant details', 'Import your menu', 'Print the QR code', 'Pairing suggestions', 'Generate suggestions'] });
await check('A10 setup: the wine director only views the details', `${A}/setup`, { has: ['Only the owner or general manager changes these details'], hasNot: ['Save details'] });
await check('A12 QR page', `${A}/qr`, { has: ['QR code', 'Print table tent', 'PNG 1024 px', 'SVG', 'QR code that opens', `/r/${slug}`] });
await check('sample menu CSV is public', '/api/v1/import-samples/menu', { cookie: '', has: ['category,name,description,price'] });
await check('sample wines CSV is public', '/api/v1/import-samples/wines', { cookie: '', has: ['producer,wine,vintage'] });
await check('sample sales CSV is public', '/api/v1/import-samples/sales', { cookie: '', has: ['business date,check number,guests,category,item,quantity,net amount'] });
await check('unknown sample', '/api/v1/import-samples/beer', { cookie: '', status: 404 });

const qrUrl = `/api/v1/restaurants/${slug}/qr`;
const svg = await fetch(`${base}${qrUrl}?format=svg`, { headers: { cookie: SESSION } });
const svgText = await svg.text();
expect('QR as SVG', svg.status === 200 && /image\/svg\+xml/.test(svg.headers.get('content-type') ?? '') && svgText.includes('<svg'), `${svg.status} ${svg.headers.get('content-type')}`);
const png = async (q) => { const r = await fetch(`${base}${qrUrl}?${q}`, { headers: { cookie: SESSION } }); const b = Buffer.from(await r.arrayBuffer()); return { r, b, width: b.readUInt32BE(16) }; };
const p1 = await png('format=png');
expect('QR as PNG (real PNG, default 1024 px, attachment on request)', p1.r.status === 200 && p1.b.subarray(1, 4).toString() === 'PNG' && p1.width === 1024, `${p1.r.status} width ${p1.width}`);
expect('QR size is clamped: 10 px becomes 128, a huge size becomes 4096', (await png('format=png&size=10')).width === 128 && (await png('format=png&size=99999')).width === 4096);
const dl = await fetch(`${base}${qrUrl}?format=svg&download=1`, { headers: { cookie: SESSION } });
expect('QR download has an attachment filename', /attachment; filename="wine-match-halka\.svg"/.test(dl.headers.get('content-disposition') ?? ''), dl.headers.get('content-disposition'));
await check('QR with an unknown format', `${qrUrl}?format=gif`, { cookie: SESSION, status: 422 });
await check('QR of a restaurant the user cannot access', '/api/v1/restaurants/nope/qr', { cookie: SESSION, status: 403 });

const upload = async (kind, name, content, headers = write()) => {
  const fd = new FormData();
  if (content !== null) fd.append('file', new Blob([content]), name);
  const res = await fetch(`${base}/api/v1/imports/${kind}?restaurant=${slug}`, { method: 'POST', headers, body: fd });
  const text = await res.text();
  return { res, text, body: (() => { try { return JSON.parse(text); } catch { return {}; } })() };
};
const CSV = 'category,name,description,price\nStarters,Smoke test dish,Tasting,"46,50 zł"\n,Smoke test two,,abc\nMains,Duck breast,Changed text,118\n';
const up = await upload('menu', 'smoke.csv', CSV);
expect('upload a CSV: 201 with a preview', up.res.status === 201 && up.body.status === 'preview_ready' && up.body.summary?.total === 3, `${up.res.status} ${up.text.slice(0, 200)}`);
const rowsOf = up.body.rows ?? [];
expect('the preview normalises, flags and recognises existing dishes', rowsOf[0]?.fields.price === '46.5' && rowsOf[0].include === true && rowsOf[1]?.issues.some((i) => i.level === 'error' && i.field === 'price') && rowsOf[1].include === false && rowsOf[2]?.action === 'update' && rowsOf[2].include === false && up.body.summary.withErrors === 1 && up.body.summary.updates === 1, JSON.stringify(up.body.summary));
const jobUrl = `/api/v1/imports/${up.body.id}?restaurant=${slug}`;
await check('read the preview back', jobUrl, { cookie: SESSION, has: ['Smoke test dish', 'preview_ready'] });
await check('the preview is also shown in the dashboard', `${A}/import/menu?job=${up.body.id}`, { has: ['Check and correct', 'Smoke test dish', 'Import 1 dish', 'Check again', 'Cancel import', 'smoke.csv'] });
await check('the import preview in Polish: issues translated by code, values quoted', `${A}/import/menu?job=${up.body.id}`, { cookie: `${SESSION}; wm_lang=pl`, has: ['2. Sprawdź i popraw', 'Popraw: ', '„abc” nie jest ceną.', 'Już jest w menu', 'Importuj 1 danie'], hasNot: ['is not a price', 'Check and correct'] });
await check('correct a row: the error goes and the row is ticked', `/api/v1/imports/${up.body.id}/rows?restaurant=${slug}`, { method: 'PATCH', body: { rows: [{ rowNumber: 2, fields: { price: '52,00', name: 'Smoke test three' } }] }, headers: write(), has: ['"price":"52"', '"withErrors":0'] });
await check('rows body is validated', `/api/v1/imports/${up.body.id}/rows?restaurant=${slug}`, { method: 'PATCH', body: { rows: 'x' }, headers: write(), status: 422 });
await check('an unknown row is refused', `/api/v1/imports/${up.body.id}/rows?restaurant=${slug}`, { method: 'PATCH', body: { rows: [{ rowNumber: 99, include: true }] }, headers: write(), status: 422, has: ['unknown_row'] });
await check('uploading needs the CSRF token', `/api/v1/imports/menu?restaurant=${slug}`, { method: 'POST', cookie: SESSION, status: 403 });
await check('cancel the import', jobUrl, { method: 'DELETE', headers: write(), status: 204 });
await check('a cancelled import stays visible as cancelled', jobUrl, { cookie: SESSION, has: ['cancelled'] });
await check('a cancelled import cannot be corrected', `/api/v1/imports/${up.body.id}/rows?restaurant=${slug}`, { method: 'PATCH', body: { rows: [{ rowNumber: 1, include: false }] }, headers: write(), status: 422, has: ['job_closed'] });
await check('a cancelled import cannot be confirmed', `/api/v1/imports/${up.body.id}/confirm?restaurant=${slug}`, { method: 'POST', headers: write(), status: 422, has: ['job_closed'] });
await check('an import of another restaurant is not found', `/api/v1/imports/${up.body.id}?restaurant=nope`, { cookie: SESSION, status: 403 });

const refused = [
  ['a Word file', 'menu', 'menu.docx', 'x', 'unsupported_format'],
  ['an old .xls file', 'menu', 'menu.xls', 'x', 'legacy_xls'],
  ['text pretending to be a spreadsheet', 'menu', 'menu.xlsx', 'just text', 'format_mismatch'],
  ['a CSV with a header and no rows', 'menu', 'menu.csv', 'name,price\n', 'no_rows']
];
for (const [label, kind, name, content, code] of refused) {
  const r = await upload(kind, name, content);
  expect(`upload refused: ${label}`, r.res.status === 422 && r.body.error?.code === code, `${r.res.status} ${r.text.slice(0, 120)}`);
}
const empty = await upload('menu', 'empty.csv', '');
expect('upload refused: an empty file', empty.res.status === 422 && empty.body.error?.code === 'empty_file', `${empty.res.status} ${empty.text.slice(0, 120)}`);
const nofile = await upload('menu', 'x', null);
expect('upload refused: no file at all', nofile.res.status === 422, `${nofile.res.status}`);
await check('upload to an unknown kind', `/api/v1/imports/beer?restaurant=${slug}`, { method: 'POST', headers: write(), body: undefined, status: 404 });
await check('sales upload without a file is refused, nothing saved', `/api/v1/imports/sales?restaurant=${slug}`, { method: 'POST', headers: write(), body: undefined, status: 422 });

// a wine list through the same door, as the general manager (who may import and edit the restaurant)
const WINES_CSV = 'producer;wine;vintage;style;glass;bottle\nSmoke Winery;Test Riesling;2022;Białe;48;210\n';
const gmUp = await upload('wines', 'smoke-wines.csv', WINES_CSV, gmw);
expect('the general manager can upload a wine list (semicolons, Polish headings)', gmUp.res.status === 201 && gmUp.body.rows?.[0]?.fields.style === 'white' && gmUp.body.rows[0].fields.glassPrice === '48' && gmUp.body.rows[0].include === true, `${gmUp.res.status} ${gmUp.text.slice(0, 200)}`);
await check('and cancel it', `/api/v1/imports/${gmUp.body.id}?restaurant=${slug}`, { method: 'DELETE', headers: gmw, status: 204 });
await check('the general manager may edit the restaurant details', `/admin/${slug}/setup`, { cookie: GM, has: ['Save details', 'Changing the address name stops every printed QR code from working'], hasNot: ['Only the owner or general manager changes these details'] });
await check('the general manager sees the QR code', `/admin/${slug}/qr`, { cookie: GM, has: ['Print table tent'] });

const waiter = await apiLogin('kelner@halka.pl', PASSWORD);
expect('a waiter has no dashboard access: right password, 403, no cookie', waiter.res.status === 403 && waiter.body.error?.code === 'no_panel_access' && waiter.setCookie.length === 0, `${waiter.res.status} ${waiter.text}`);
await check('the waiter pairing lookup stays public', `/r/${slug}/staff?dish=${duck}`, { cookie: '', has: ['Say:'] });
await check('the waiter whole table stays public', `/r/${slug}/staff/table?dish=${tartare}&dish=${duck}`, { cookie: '', has: ['This bottle:'] });

// --- dashboard (read-only screens of Phase 2)
await check('admin root redirects to the dashboard', '/admin', { has: ['Dashboard', 'Sommelier-led dishes'] });
await check('A1 dashboard', A, { has: ['Dashboard', 'Sommelier-led dishes', 'Published dishes', 'Wines on the list', 'Approved pairings', 'engine suggestions are waiting', 'Review queue', 'Recommended for your dish', '<details data-explain="dashboard"', 'What do these tiles count?'], hasNot: [...OLD_LABELS, ' open=""'] });
// E04 F1 (spec 2026-10-15-kpi-dashboard): the Guest usage section — the tiles or, without guest sessions, the empty state; never the section error
await check('A1 guest usage', A, { has: ['id="usage-title"', '>Guest usage</h2>', 'Last 28 days · '], hasNot: ['Guest activity', 'Analytics are temporarily unavailable.'] });
await check('A1 guest usage in Polish', A, { cookie: `${SESSION}; wm_lang=pl`, has: ['>Korzystanie gości</h2>', 'Ostatnie 28 dni · '], hasNot: ['Analityka jest chwilowo niedostępna.'] });
// E04 F2 (spec 2026-10-15-kpi-dashboard): the Sales section first — the tiles or, without POS sales in the window, the empty state; never the section error
await check('A1 sales', A, { has: ['id="sales-title"', '>Sales</h2>', 'Wine attach rate'], hasNot: ['Analytics are temporarily unavailable.'] });
await check('A1 sales in Polish', A, { cookie: `${SESSION}; wm_lang=pl`, has: ['>Sprzedaż</h2>', 'Wine Attach Rate'], hasNot: ['Analityka jest chwilowo niedostępna.'] });
// E04 F3: the Pairing performance table (the demo has approved pairings, so rows with or without views), top 10 and ?pairs=all
await check('A1 pairing performance', A, { has: ['id="pairings-title"', '>Pairing performance</h2>', 'data-pairing-row=', `href="${A}?pairs=all"`, 'data-explain="performance"'], hasNot: ['Analytics are temporarily unavailable.'] });
await check('A1 pairing performance: all rows', `${A}?pairs=all`, { has: ['>Pairing performance</h2>', 'data-pairing-row=', 'Show top 10'], hasNot: ['Analytics are temporarily unavailable.', '>Show all '] });
await check('A2 menu', `${A}/menu`, { has: ['Beef tartare', 'Draft, needs check', 'to review', 'Published', 'Filter', 'data-explain="menu"', 'How does a taste profile affect pairings?'] });
await check('A2 menu: text filter', `${A}/menu?q=porcini`, { has: ['Wild mushroom risotto'], hasNot: ['Beef tartare'] });
await check('A2 menu: category filter', `${A}/menu?category=Desserts`, { has: ['Dark chocolate tart'], hasNot: ['Duck breast'] });
await check('A2 menu: no results', `${A}/menu?q=zzzz`, { has: ['No dishes found', 'Try another search or category.'] });
await check('A3 dish details', `${A}/menu/${duck}`, { has: ['Duck breast', 'Top matches with this profile', 'Taste profile', 'Manage pairings', 'View as guest', 'Translations', 'name="name_pl"', 'value="Pierś z kaczki"', 'name="description_en"', 'Save translations', 'data-explain="score"', 'How does the engine score a pairing?', 'Every pairing starts at 72'] });
await check('A3 unknown dish', `${A}/menu/00000000-0000-4000-8000-000000000000`, { status: 404 });
await check('A4 wine list', `${A}/wines`, { has: ['Wine list', '19 active wines', 'Hidden', 'Bottle only', 'Hochar', 'data-explain="wines"', 'What does hiding a wine do?'] });
await check('A4 wine list: style filter', `${A}/wines?style=sweet`, { has: ['Royal Tokaji'], hasNot: ['Marcel Lapierre'] });
await check('A4 wine list: no results', `${A}/wines?q=zzzz`, { has: ['No wines found'] });
const list = await (await fetch(`${base}${A}/wines`, { headers: { cookie: SESSION } })).text();
const hidden = /href="[^"]*\/wines\/([0-9a-f-]{36})"[^>]*>Château Musar/.exec(list)?.[1];
if (hidden) await check('A5 wine details of a hidden wine', `${A}/wines/${hidden}`, { has: ['Hidden from guests', 'Château Musar'] });
await check('A5 wine details', `${A}/wines/${wine}`, { has: ['Listing', 'Best dishes for this wine', 'Wine profile', 'Approved pairings', 'Duck breast', 'Translations', 'name="tastingNote_pl"', 'name="country_en"', 'data-explain="score"'] });
await check('A5 unknown wine', `${A}/wines/00000000-0000-4000-8000-000000000000`, { status: 404 });
await check('A6 pairings index redirects to a dish', `${A}/pairings`, { has: ['What guests see now', 'Approved for guests'] });
await check('A6 pairings of a dish', `${A}/pairings/${duck}`, { has: ['Pairings: Duck breast', 'Sommelier approved', 'Primary', 'What guests see now', 'Sommelier’s pairing', '<span class="sr-only"> Engine match score</span>', 'data-explain="pairings"', 'How do guests see your pairings?', 'data-explain="suggestions"', '<span class="sr-only">How do guests see engine suggestions?</span>'], hasNot: [...OLD_LABELS, 'title="Engine match score"'] });
await check('A7 review queue', `${A}/review`, { has: ['Review queue', 'dishes have at least one approved pairing', 'suggestions left', 'Open pairings', 'role="progressbar"', 'aria-valuenow', 'data-explain="review"', 'What does approving do?'], hasNot: ['data-state="indeterminate"', ...OLD_LABELS] });
await check('A11 publish: the engine’s label for unreviewed suggestions', `${A}/publish`, { has: ['Guest settings', 'data-explain="publish"', 'What do these settings change?', 'The “Whole table” bottle still comes from the whole list.'], hasNot: [...OLD_LABELS, 'When off, guests only see pairings you approved.'] });
// A14 opportunities (spec 2026-10-16-sommelier-opportunities, F2): outside (lists), works without JavaScript; the demo data has some
await check('A14 opportunities', `${A}/opportunities`, { has: ['Opportunities | Wine Match dashboard', '>Opportunities</h1>', '<details data-explain="opportunities"', 'What are opportunities?', 'Current pairings:', '>Opportunity<', 'Add to suggestions', '>Ignore<', 'data-opportunity="wine_unpaired"', `name="back" value="${A}/opportunities"`], hasNot: [' open=""', 'Powered by AI', ' AI '] });
await check('A14 opportunities in Polish', `${A}/opportunities`, { cookie: `${SESSION}; wm_lang=pl`, has: ['>Okazje</h1>', '>Okazja<', 'Dodaj do propozycji', 'Ignoruj', 'Obecne parowania:', 'Czym są okazje?'], hasNot: [' AI ', 'sztuczn'] });
await check('A14 of a restaurant without access: 403', '/admin/nope/opportunities', { status: 403 });
await check('A6 a dish with opportunities has their card', `${A}/pairings/${risotto}`, { has: ['Opportunities for this dish', 'All opportunities', 'data-explain="opportunities"', 'data-explain="pairings"', 'Add to suggestions'] });
await check('A1 links to the opportunities, the sidebar too (no counter)', A, { has: ['Opportunities: ', `href="${A}/opportunities">Open opportunities</a>`, `href="${A}/opportunities"`] });
await check('a restaurant the user has no access to: 403', '/admin/nope', { status: 403 });
await check('dashboard uses no guest wording', A, { hasNot: ['AI recommendation', 'Powered by AI'] });

await check('A11 publish', `${A}/publish`, { has: ['Before you publish', 'Guest settings', 'Fill empty places with engine picks', 'Publish changes', 'Last published'] });
await check('A6 has the decision controls', `${A}/pairings/${duck}`, { has: ['Approved for guests', 'Engine suggestions', 'Add your own pairing', 'History', 'Set role'] });
await check('flash: saved', `${A}/pairings/${duck}?saved=approved`, { has: ['Pairing approved.'] });
await check('flash: version conflict', `${A}/pairings/${duck}?error=version_conflict`, { has: ['changed by someone else'] });
await check('flash: unknown codes show no message', `${A}/pairings/${duck}?saved=zzz`, { hasNot: ['Pairing approved.', 'Not saved'] });
await check('A7 review has approve controls', `${A}/review`, { has: ['Approve all', 'Approve', 'Reject'] });
await check('A4 wine list has availability controls', `${A}/wines`, { has: ['Hide', 'Show'] });
await check('dashboard nav has Publish', A, { has: ['Publish'] });
await check('publish page of a restaurant without access: 403', '/admin/nope/publish', { status: 403 });

// --- dashboard in Polish (spec 2026-10-15-polish-language, phase 2): wm_lang cookie, then Accept-Language, then English
const PLC = `${SESSION}; wm_lang=pl`;
await check('A0 sign-in in Polish from Accept-Language', '/admin/login', { cookie: '', headers: PL, has: ['<html lang="pl"', 'Zaloguj się', 'Służbowy e-mail', 'Hasło', 'aria-label="Język panelu"', 'name="lang"'], hasNot: ['Work e-mail'] });
await check('A0 sign-in in English without a header or cookie', '/admin/login', { cookie: '', has: ['<html lang="en"', 'Work e-mail', 'aria-label="Dashboard language"'], hasNot: ['Służbowy e-mail'] });
await check('A0 sign-in: the cookie wins over the browser', '/admin/login', { cookie: 'wm_lang=en', headers: PL, has: ['<html lang="en"', 'Work e-mail'] });
await check('A0 Polish error message by code', '/admin/login?error=invalid_credentials', { cookie: '', headers: PL, has: ['Nieprawidłowy e-mail lub hasło'] });
await check('A1 dashboard with wm_lang=pl', A, { cookie: PLC, headers: { 'accept-language': 'en-GB' }, has: ['<html lang="pl"', 'Pulpit', 'Karta win', 'Parowania', 'Do przeglądu', 'Publikacja', 'Kod QR', 'Ustawienia', 'Wyloguj', 'Dania z parowaniem sommeliera', 'Wymaga uwagi', 'aria-current="true"', '<title>Pulpit | Panel Wine Match</title>'], hasNot: ['Sign out', 'Sommelier-led dishes'] });
await check('A2 menu in Polish', `${A}/menu`, { cookie: PLC, has: ['Szukaj dań', 'Przystawki', 'Szkic, do sprawdzenia', 'Opublikowane', '<title>Menu | Panel Wine Match</title>'] });
await check('A4 wine list in Polish: styles, prices with NBSP', `${A}/wines`, { cookie: PLC, has: ['Karta win', 'Tylko butelka', 'Czerwone', '\u00a0zł', 'Ukryj'] });
await check('A6 pairings in Polish: roles, flash by code, Polish engine reasons', `${A}/pairings/${duck}?saved=approved`, { cookie: PLC, has: ['Parowanie zatwierdzone.', 'Zatwierdzone dla gości', 'Podstawowe', 'Najlepsza cena', 'Propozycje silnika', 'Co teraz widzą goście', 'Ustaw rolę', 'Jak gość widzi Twoje pary?', 'Gość widzi najwyżej 4 wina.'], hasNot: ['Approved for guests', 'Set role', ...OLD_LABELS] });
await check('A6 Polish error flash by code', `${A}/pairings/${duck}?error=version_conflict`, { cookie: PLC, has: ['Nie zapisano', 'Ktoś przed chwilą to zmienił'] });
await check('A7 review queue in Polish', `${A}/review`, { cookie: PLC, has: ['Do przeglądu', 'Zatwierdź', 'Odrzuć', 'Otwórz parowania', 'para sommeliera'], hasNot: OLD_LABELS });
await check('A3 dish in Polish: content in the panel language', `${A}/menu/${duck}`, { cookie: PLC, has: ['Pierś z kaczki', 'Tłumaczenia', 'Zapisz tłumaczenia'] });
await check('A6 note form in Polish has PL and EN fields', `${A}/pairings/${duck}`, { cookie: PLC, has: ['name="comment_pl"', 'name="comment_en"', 'Pinot noir i sos wiśniowy'] });
await check('A10 content language and translations', `${A}/setup`, { has: ['Content language and translations', 'name="contentLocale"', 'name="city_pl"', 'value="Warszawa"'] });
await check('A1 panel has the language switch at the top', A, { has: ['aria-label="Polski"', 'aria-label="English"', '>Polski<', '>English<'] });
await check('A10 setup in Polish', `${A}/setup`, { cookie: PLC, has: ['Lista kroków', 'Dane restauracji', 'Zaimportuj menu', 'Wydrukuj kod QR', 'W szkicu: 4 z 15 profili dań.'] });
await check('A11 publish in Polish', `${A}/publish`, { cookie: PLC, has: ['Przed publikacją', 'Opublikuj zmiany', 'Ostatnia publikacja:', 'Co zmieniają te ustawienia?', 'z całej karty'], hasNot: OLD_LABELS });
await check('A12 QR in Polish', `${A}/qr`, { cookie: PLC, has: ['Kod QR', 'Drukuj stojak na stolik'] });
await check('guest pages ignore wm_lang (no cookies for guests)', R, { cookie: 'wm_lang=pl', has: ['<html lang="en"', 'Pick your dish'], hasNot: ['Wybierz danie'] });
// the switch is a plain form post to a server action: no JavaScript, no session needed
const loginHtml = await (await fetch(`${base}/admin/login`)).text();
const langAction = /name="(\$ACTION_ID_[0-9a-f]+)"\/><input type="hidden" name="back"/.exec(loginHtml)?.[1];
expect('the language switch is a server-action form on the sign-in page', !!langAction, 'no action id before the back field');
if (langAction) {
  const post = async (fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fetch(`${base}/admin/login`, { method: 'POST', body: fd, redirect: 'manual' });
  };
  const sw = await post({ [langAction]: '', lang: 'pl', back: `/admin/login?next=${encodeURIComponent(`/admin/${slug}/review`)}` });
  const sc = sw.headers.getSetCookie?.().join(' | ') ?? '';
  expect('switching to PL sets wm_lang=pl (SameSite=Lax, a year, /admin) and goes back', sw.status === 303 && /wm_lang=pl/.test(sc) && /SameSite=lax/i.test(sc) && /Max-Age=31536000/.test(sc) && /Path=\/admin/.test(sc) && !/wm_session/.test(sc) && (sw.headers.get('location') ?? '') === `/admin/login?next=${encodeURIComponent(`/admin/${slug}/review`)}`, `${sw.status} ${sc} ${sw.headers.get('location')}`);
  const evil = await post({ [langAction]: '', lang: 'xx', back: 'https://evil.example/' });
  expect('the switch ignores an unknown language and a foreign address', evil.status === 303 && !(evil.headers.getSetCookie?.() ?? []).some((c) => c.startsWith('wm_lang')) && evil.headers.get('location') === '/admin', `${evil.status} ${evil.headers.get('location')}`);
}

// --- results report (spec 2026-11-18-owner-proof-report): A33, A34 and their routes. Reads and refusals only, no launch day is ever set.
// The demo data has no launch day, so A33 and A34 show their "set the launch day first" states; the report body, the print element and the
// Ctrl/Cmd+P line need a launch day and a POS import and are covered by proof-report.e2e.test.ts.
const proofPath = `/admin/${slug}/proof`;
await check('A33 results report: the General Manager gets the page', proofPath, { cookie: GM, has: ['<title>Results report | Wine Match dashboard</title>', '>Results report</h1>', 'Set the launch day first'] });
await check('A33 results report: the Wine Director is refused (403)', proofPath, { cookie: SESSION, status: 403, hasNot: ['Set the launch day first'] });
await check('A33 results report: no session goes to sign-in', proofPath, { cookie: '', redirect: 'manual', status: 307, location: `/admin/login?next=${encodeURIComponent(proofPath)}` });
await check('A34 printable report: the General Manager gets the page', `${proofPath}/print`, { cookie: GM, has: ['<title>Results report, printable version | Wine Match dashboard</title>', 'Set the launch day first', `href="${proofPath}"`], hasNot: ['data-print-button'] });
await check('A34 printable report: the Wine Director is refused (403)', `${proofPath}/print`, { cookie: SESSION, status: 403, hasNot: ['Set the launch day first'] });
await check('A34 printable report: no session goes to sign-in', `${proofPath}/print`, { cookie: '', redirect: 'manual', status: 307, location: `/admin/login?next=${encodeURIComponent(`${proofPath}/print`)}` });
const proofApi = `/api/v1/restaurants/${slug}/proof-report`;
const proofRead = await check('proof report API: the General Manager reads the report', proofApi, { cookie: GM, has: ['"window"', '"report"', '"launch"', '"verdict"', '"history"'] });
const proofBody = JSON.parse(proofRead.text || '{}');
expect('proof report API has the documented shape ({window, report, launch.current/history/changes}) and an ETag of the current entry', Number.isInteger(proofBody.window) && typeof proofBody.report?.verdict === 'string' && Array.isArray(proofBody.report?.caveats) && Array.isArray(proofBody.launch?.history) && Number.isInteger(proofBody.launch?.changes) && 'current' in (proofBody.launch ?? {}) && (proofRead.res.headers.get('etag') ?? '') === `"${proofBody.launch?.current?.id ?? 'none'}"` && /no-store/.test(proofRead.res.headers.get('cache-control') ?? ''), proofRead.text.slice(0, 200));
await check('proof report API: the Wine Director is refused (403)', proofApi, { cookie: SESSION, status: 403, hasNot: ['"report"'] });
await check('proof report API: no session is 401', proofApi, { cookie: '', status: 401 });
await check('proof report API: window=0 is 422', `${proofApi}?window=0`, { cookie: GM, status: 422, has: ['invalid_window'] });
const proofLaunch = `/api/v1/restaurants/${slug}/proof-launch`;
const proofBefore = { etag: proofRead.res.headers.get('etag'), launch: JSON.stringify(proofBody.launch) };
await check('proof launch API: no session cannot set the launch day (401)', proofLaunch, { method: 'POST', body: { launchDay: '2026-02-02', expectedCurrent: null }, cookie: '', status: 401 });
await check('proof launch API: setting it without the CSRF token is refused (403), nothing is saved', proofLaunch, { method: 'POST', body: { launchDay: '2026-02-02', expectedCurrent: null }, cookie: GM, status: 403, has: ['csrf'] });
const proofAfter = await check('proof report API: the launch log is unchanged after the refusals', proofApi, { cookie: GM, has: ['"launch"'] });
expect('the launch log, its current entry and the ETag are the same as before the refusals', proofAfter.res.headers.get('etag') === proofBefore.etag && JSON.stringify(JSON.parse(proofAfter.text || '{}').launch) === proofBefore.launch, `${proofBefore.etag} ${proofBefore.launch} -> ${proofAfter.res.headers.get('etag')} ${proofAfter.text.slice(0, 200)}`);

await check('sign out', '/api/v1/auth/logout', { method: 'POST', headers: write(), status: 204 });
await check('after sign-out the old session is dead', '/api/v1/auth/me', { cookie: SESSION, status: 401 });
await check('after sign-out the dashboard asks to sign in again', `/admin/${slug}`, { cookie: SESSION, redirect: 'manual', status: 307, location: '/admin/login' });
await check('the other (manager) session is unaffected', '/api/v1/auth/me', { cookie: GM, has: ['manager'] });

console.log(failures ? `\n${failures} check(s) failed` : '\nAll smoke checks passed');
process.exit(failures ? 1 : 0);
