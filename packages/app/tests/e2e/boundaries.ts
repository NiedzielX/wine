import { DEMO_PASSWORD } from '@wine-match/core';
import { queryDatabase } from '@wine-match/testkit';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, inject } from 'vitest';
import { NEW_RESTAURANT, NEW_RESTAURANT_TEAM } from './new-restaurant';

/** Shared by the access-boundary e2e files (.ai/docs/engineering-standards.md §10): sessions, plain fetch helpers, whole payloads, table digest. */
export const HALKA = 'halka';
export const BISTRO = NEW_RESTAURANT.slug;
export const base = () => inject('e2e').baseUrl;
export const origin = () => new URL(base()).origin;
export const db = () => inject('e2e').databaseUrl;

export type Session = { cookie: string; csrf: string };
export async function signIn(email: string, password: string): Promise<Session> {
  const res = await fetch(`${base()}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: origin() }, body: JSON.stringify({ email, password }) });
  expect(res.status, `sign in ${email}`).toBe(200);
  const token = /wm_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
  return { cookie: `wm_session=${token}`, csrf: ((await res.json()) as { csrfToken: string }).csrfToken };
}
export const halkaSommelier = () => signIn('marta@halka.pl', DEMO_PASSWORD);
export const halkaManager = () => signIn('tomasz@halka.pl', DEMO_PASSWORD);
export const bistroOwner = () => signIn(NEW_RESTAURANT.ownerEmail, NEW_RESTAURANT.password);
export const bistroManager = () => signIn(NEW_RESTAURANT_TEAM.manager.email, NEW_RESTAURANT_TEAM.password);
export const bistroSommelier = () => signIn(NEW_RESTAURANT_TEAM.sommelier.email, NEW_RESTAURANT_TEAM.password);

export const get = (s: Session, path: string) => fetch(`${base()}${path}`, { headers: { cookie: s.cookie }, redirect: 'manual' });
export const send = (s: Session, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) =>
  fetch(`${base()}${path}`, {
    method,
    headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, origin: origin(), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
export const errorCode = async (res: Response) => ((await res.json()) as { error?: { code?: string } }).error?.code;

/** A GET answer as text: the whole payload, so "nothing changed" compares everything, not a count. */
export async function payload(s: Session, path: string): Promise<string> {
  const res = await get(s, path);
  expect(res.status, path).toBe(200);
  return res.text();
}

/** One digest per table the attempts could touch: md5 over every row's text, ordered. Equal before and after means no row changed. */
/**
 * Every table of the schema except the migration log (checked against information_schema by `assertTablesCovered()`): translations
 * live in `dish`/`wine` columns and import rows in `import_job`, so there are no separate tables for them. `session` has no
 * last-seen column, so reads do not change it; `guest_interaction` (usage events) changes on guest page views by design (tests
 * override it per case). Tables left out entirely: `NOT_DIGESTED` below.
 */
export const TABLES = ['restaurant', 'dish', 'wine', 'pairing', 'sommelier_decision', 'membership', 'app_user', 'session', 'auth_token', 'auth_event', 'published_version', 'import_job', 'recommendation_code', 'sales_record', 'opportunity_dismissal', 'guest_interaction', 'profile_edit', 'catalog_edit', 'restaurant_pick', 'pick_edit', 'proof_launch_day', 'audit_log'];
/**
 * The ONLY tables deliberately left out of the digest, each with its reason. Nothing else may be left out: `assertTablesCovered()`
 * accepts a table outside TABLES only when it is named here.
 */
export const NOT_DIGESTED: ReadonlyMap<string, string> = new Map([
  // request-limit counters (E21 F3): every public and sign-in request, refused ones included, counts here by design, so a "this request
  // changed nothing" check would always fail; holds only keyed hashes, checked by rate-limits.e2e.test.ts
  ['rate_limit_bucket', 'infrastructure counters that every public request changes by design']
]);
/** Fails when the schema has a table the digest does not cover (a new table must join TABLES, or NOT_DIGESTED with a reason). */
export async function assertTablesCovered(): Promise<void> {
  const all = (await queryDatabase<{ t: string }>(db(), `select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not like 'mikro_orm%' order by 1`, [])).map((r) => r.t);
  expect(all.filter((t) => !TABLES.includes(t) && !NOT_DIGESTED.has(t)), 'tables missing from the digest').toEqual([]);
  // the exclusion list stays honest: no table both digested and excluded, and no exclusion of a table that does not exist
  expect([...NOT_DIGESTED.keys()].filter((t) => TABLES.includes(t) || !all.includes(t)), 'stale or overlapping NOT_DIGESTED entries').toEqual([]);
}
export async function digest(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of TABLES) {
    const rows = await queryDatabase<{ d: string }>(db(), `select coalesce(md5(string_agg(x::text, '|' order by x::text)), 'empty') as d from ${t} x`, []);
    out[t] = rows[0]!.d;
  }
  return out;
}

export async function sampleCsv(kind: string): Promise<string> {
  const res = await fetch(`${base()}/api/v1/import-samples/${kind}`);
  expect(res.status).toBe(200);
  return res.text();
}
export async function stageImport(s: Session, slug: string, kind: 'wines' | 'menu'): Promise<{ id: string; fileName: string }> {
  const form = new FormData();
  form.append('file', new File([await sampleCsv(kind)], `${slug}-${kind}-staged.csv`, { type: 'text/csv' }));
  const res = await fetch(`${base()}/api/v1/imports/${kind}?restaurant=${slug}`, { method: 'POST', headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, origin: origin() }, body: form });
  expect(res.status, `stage ${kind} import for ${slug}`).toBe(201);
  return (await res.json()) as { id: string; fileName: string };
}

export type Member = { membershipId: string; email: string; role: string; status: string; version: number };
export const members = async (s: Session, slug: string) => ((await (await get(s, `/api/v1/restaurants/${slug}/team`)).json()) as { members: Member[] }).members;


/** The panels that host the server actions: Next.js answers 409 "Server Action unavailable" when a form is posted to a page that does not reference the action. */
const ACTION_HOSTS = ['/setup', '/publish', '/review', '/opportunities', '/wines', '/import/wines', '/team'];

/** The id of a server action in the build's own manifest. */
export function actionId(exportedName: string): string {
  const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../../.next/server/server-reference-manifest.json', import.meta.url)), 'utf8')) as { node: Record<string, { exportedName: string }> };
  const id = Object.entries(manifest.node).find(([, v]) => v.exportedName === exportedName)?.[0];
  if (!id) throw new Error(`no server action named ${exportedName} in the build`);
  return id;
}

/**
 * A server action posted as a plain form (no JavaScript) to `path`, with or without a session: for the doors outside `[slug]`
 * (sign-in, sign-out, language, accept an invitation). Fields may repeat (`[name, value]` pairs). Returns status, redirect target and
 * the cookies set.
 */
export async function postForm(cookie: string | undefined, exportedName: string, path: string, fields: Array<[string, string]>): Promise<{ status: number; location: string; setCookie: string }> {
  const form = new FormData();
  form.set(`$ACTION_ID_${actionId(exportedName)}`, '');
  for (const [k, v] of fields) form.append(k, v);
  const res = await fetch(`${base()}${path}`, { method: 'POST', body: form, redirect: 'manual', headers: { origin: origin(), 'sec-fetch-site': 'same-origin', ...(cookie ? { cookie } : {}) } });
  await res.text();
  return { status: res.status, location: res.headers.get('location') ?? '', setCookie: res.headers.get('set-cookie') ?? '' };
}

/**
 * A server action called the way the client router calls it (`Next-Action` header, arguments encoded by React's own `encodeReply`),
 * for actions whose result is the form's state (`useActionState`, e.g. `inviteMember`): returns the RSC text of the answer, which
 * carries the returned state, and the redirect the action asked for (`x-action-redirect`), if any.
 */
export async function callAction(s: Session | undefined, exportedName: string, path: string, args: unknown[]): Promise<{ status: number; text: string; redirect: string }> {
  const { encodeReply } = (await import('next/dist/compiled/react-server-dom-webpack/client.node' as string)) as { encodeReply: (v: unknown) => Promise<string | FormData> };
  const body = await encodeReply(args);
  const res = await fetch(`${base()}${path}`, {
    method: 'POST', body, redirect: 'manual',
    headers: { 'next-action': actionId(exportedName), accept: 'text/x-component', origin: origin(), 'sec-fetch-site': 'same-origin', ...(s ? { cookie: s.cookie } : {}), ...(typeof body === 'string' ? { 'content-type': 'text/plain;charset=UTF-8' } : {}) }
  });
  return { status: res.status, text: await res.text(), redirect: res.headers.get('x-action-redirect') ?? res.headers.get('location') ?? '' };
}

/**
 * A server action of the panel, sent the way a browser without JavaScript sends its form: multipart POST with the action id from the
 * build's own manifest as `$ACTION_ID_<id>`, the session cookie and a same-origin `Origin`, to a page of `slug` that hosts it.
 * Returns the redirect target (`?saved=` / `?error=`). `hosts` replaces the default pages for an action that only one page references
 * (the profile editors of A3 and A5).
 */
export async function runAction(s: Session, exportedName: string, slug: string, fields: Record<string, string>, hosts: readonly string[] = ACTION_HOSTS): Promise<{ status: number; location: string }> {
  const id = actionId(exportedName);
  for (const host of hosts) {
    const form = new FormData();
    form.set(`$ACTION_ID_${id}`, '');
    for (const [k, v] of Object.entries({ slug, back: `/admin/${slug}`, ...fields })) form.set(k, v);
    const res = await fetch(`${base()}/admin/${slug}${host}`, { method: 'POST', body: form, redirect: 'manual', headers: { cookie: s.cookie, origin: origin() } });
    const text = await res.text();
    if (res.status === 409 && text.includes('Server Action unavailable')) continue;
    return { status: res.status, location: res.headers.get('location') ?? '' };
  }
  throw new Error(`no page hosts the action ${exportedName}`);
}

/**
 * The e2e database is one per run and the files share it in sequence, so a file that changes data must leave it as it found it
 * (kpi-pairings, opportunities and the staff files assume the seed). `snapshotDatabase()` records every row of every table of the
 * public schema (except the migration log); the returned function puts them back in one transaction: truncate every table, insert
 * the recorded rows, foreign keys not enforced meanwhile (`session_replication_role = replica`: the test database user is a superuser).
 */
export async function snapshotDatabase(): Promise<() => Promise<void>> {
  const tables = (await queryDatabase<{ table_name: string }>(db(), `select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not like 'mikro_orm%' order by table_name`, [])).map((t) => t.table_name);
  const rows: Record<string, unknown> = {};
  for (const t of tables) rows[t] = (await queryDatabase<{ j: unknown }>(db(), `select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) as j from "${t}" x`, []))[0]!.j;
  return async () => {
    const sql = ['begin', 'set local session_replication_role = replica', ...tables.map((t) => `truncate "${t}" cascade`), ...tables.map((t) => `insert into "${t}" select * from jsonb_populate_recordset(null::"${t}", $snap$${JSON.stringify(rows[t])}$snap$::jsonb)`), 'commit'].join(';\n');
    await queryDatabase(db(), sql, []);
  };
}
