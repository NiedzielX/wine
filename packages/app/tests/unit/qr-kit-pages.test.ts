import { createElement, type FunctionComponent } from 'react';
import { prerender } from 'react-dom/static';
import { beforeAll, describe, expect, it } from 'vitest';
import QrPage from '@/app/(admin)/admin/[slug]/qr/page';
import { SESSION_COOKIE } from '@/server/auth';
import { loginAs } from './helpers';

/**
 * Spec 2026-11-04-restaurant-operations, F4 (A29 on A12): the kit as the server sends it with NO PUBLIC_BASE_URL (the unit suite's
 * environment, like a fresh local run). AC17: the sticker sheet has 24 stickers with the one guest address, no table number in it.
 * AC18: the print button is disabled and the alert says why. The case with a public address is in qr-kit-pages-public.test.ts.
 */
type NextState = { headers: Map<string, string>; cookies: Map<string, string>; RedirectSignal: new (u: string) => Error & { url: string } };
const state = () => (globalThis as unknown as { __wmNext: NextState }).__wmNext;
type Page = FunctionComponent<{ params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string | string[]>> }>;

async function renderQr(search: Record<string, string | string[]> = {}, lang: 'en' | 'pl' = 'en'): Promise<string> {
  state().headers.clear();
  state().headers.set('x-wine-lang', lang);
  const { prelude } = await prerender(createElement(QrPage as unknown as Page, { params: Promise.resolve({ slug: 'halka' }), searchParams: Promise.resolve(search) }));
  return (await new Response(prelude).text()).replace(/<!-- -->/g, '');
}
const text = (h: string) => h.replace(/<script\b[\s\S]*?<\/script[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const all = (h: string, re: RegExp) => [...h.matchAll(re)].map((m) => m[1]);
const printButton = (h: string) => /<button[^>]*data-print-button[^>]*>/.exec(h)?.[0] ?? '';
let manager = '';
let sommelier = '';
const as = (token: string) => state().cookies.set(SESSION_COOKIE, token);

beforeAll(async () => {
  manager = (await loginAs('tomasz@halka.pl')).token;
  sommelier = (await loginAs('marta@halka.pl')).token;
});

describe('A29 QR kit without a public address', () => {
  it('AC17: ?template=sticker renders one sheet of 24 stickers, every one with the guest address and no table number in it', async () => {
    as(sommelier);
    const h = await renderQr({ template: 'sticker' });
    expect(all(h, /class="qr-sheet font-serif" data-template="(\w+)"/g)).toEqual(['sticker']);
    const urls = all(h, /class="qr-sticker" data-qr-copy="true" data-url="([^"]+)"/g);
    expect(urls).toHaveLength(24);
    expect(new Set(urls)).toEqual(new Set(['http://localhost:3000/r/halka']));
    const codes = all(h, /<img class="qr-code" src="([^"]+)"/g);
    expect(codes).toHaveLength(24);
    expect(new Set(codes)).toEqual(new Set(['/api/v1/restaurants/halka/qr?format=svg&amp;size=640']));
    expect(text(h)).toContain('A4 sheet of 24 stickers, 45 × 45 mm');
    expect(text(h)).toContain('1 page to print');
  });

  it('AC18: the print button is disabled, the alert says the address cannot be opened, and paper gets a warning instead of the codes', async () => {
    as(manager);
    for (const template of ['tent', 'sticker', 'card']) {
      const h = await renderQr({ template });
      expect(printButton(h), template).toMatch(/\bdisabled=""/);
      expect(text(h)).toContain('This code points to http://localhost:3000/r/halka , an address a guest’s phone cannot open. Set PUBLIC_BASE_URL to the public https:// address of the app. Printing is switched off until then.');
      expect(h).toMatch(/class="qr-sheets grid gap-6 print:hidden"/);
      expect(text(h)).toContain('Not for printing: this code points to http://localhost:3000/r/halka');
    }
    expect(text(await renderQr({ template: 'tent' }))).toContain('Print table tent');
    expect(text(await renderQr({ template: 'card' }))).toContain('Print cards');
  });

  it('labels "Table 1"…"Table N" are text next to the code: 3 cards on 3 pages, 40 stickers on 2 sheets, the address unchanged', async () => {
    as(sommelier);
    const cards = await renderQr({ template: 'card', tables: '3' });
    expect(all(cards, /data-table-label="true">([^<]+)</g)).toEqual(['Table 1', 'Table 2', 'Table 3']);
    expect(all(cards, /class="qr-sheet font-serif" data-template="(\w+)"/g)).toEqual(['card', 'card', 'card']);
    expect(new Set(all(cards, /data-url="([^"]+)"/g))).toEqual(new Set(['http://localhost:3000/r/halka']));
    expect(cards).not.toMatch(/\/api\/v1\/restaurants\/halka\/qr\?[^"]*table/i);
    const stickers = await renderQr({ template: 'sticker', tables: '40' });
    expect(all(stickers, /class="qr-sheet font-serif" data-template="(\w+)"/g)).toHaveLength(2);
    expect(all(stickers, /class="qr-sticker"[^>]*>[\s\S]*?<span>([^<]+)<\/span>/g)).toEqual(Array.from({ length: 40 }, (_, i) => `Table ${i + 1}`));
    const tent = await renderQr({ template: 'tent', tables: '2' });
    // a tent has two faces (one upside down): each page carries its table on both
    expect(all(tent, /data-table-label="true">([^<]+)</g)).toEqual(['Table 1', 'Table 1', 'Table 2', 'Table 2']);
    // the template links keep the count
    expect(tent).toContain('href="/admin/halka/qr?template=card&amp;tables=2"');
  });

  it('?tables=41 is refused with a message, the form shows 41 again, no label is printed and the print button stays off', async () => {
    as(manager);
    const h = await renderQr({ template: 'card', tables: '41' });
    expect(text(h)).toContain('Check the number of tables');
    expect(text(h)).toContain('“41” is not a number of tables. Enter a whole number from 1 to 40.');
    const input = /<input[^>]*name="tables"[^>]*>/.exec(h)?.[0] ?? '';
    expect(input).toContain('value="41"');
    expect(input).toContain('aria-invalid="true"');
    expect(h).not.toContain('data-table-label');
    expect(printButton(h)).toMatch(/\bdisabled=""/);
    expect(text(await renderQr({ template: 'card', tables: '40' }))).not.toContain('Check the number of tables');
  });

  it('speaks Polish with the same structure, and a signed-out visitor is sent to sign in', async () => {
    as(sommelier);
    const t = text(await renderQr({ template: 'sticker', tables: '2' }, 'pl'));
    expect(t).toContain('Drukuj arkusz naklejek');
    expect(t).toContain('Stół 1');
    expect(t).toContain('Arkusz A4, 24 naklejki 45 × 45 mm');
    expect(t).toContain('Do tego czasu drukowanie jest wyłączone.');
    expect(t).not.toMatch(/\bAI\b/);
    state().cookies.clear();
    await expect(renderQr()).rejects.toMatchObject({ name: 'RedirectSignal' });
  });
});
