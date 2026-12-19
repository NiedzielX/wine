import { AgentBrowser } from '@wine-match/testkit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { e2eSuite } from './support';

/**
 * A29 printable QR kit on A12 (spec 2026-11-04-restaurant-operations, F4, AC17, AC18, AC21). The e2e server runs without
 * PUBLIC_BASE_URL (ALLOW_LOCAL_BASE_URL=true), so every code points to localhost and printing must stay switched off. Read-only:
 * the test changes nothing in the database.
 */
describe('A29 QR kit (PostgreSQL)', () => {
  const { browser, baseUrl } = e2eSuite('qr-kit');
  const evalJs = async (js: string) => JSON.parse((await browser.run('eval', js)).trim()) as unknown;
  const open = async (query: string, marker: string) => {
    await browser.open(`${baseUrl()}/admin/halka/qr${query}`);
    await browser.waitForPageText(marker);
  };

  beforeAll(async () => {
    await AgentBrowser.verifyVersion();
    await browser.open(`${baseUrl()}/admin/login`);
    await browser.waitForPageText('Work e-mail');
    await browser.fill('input[name=email]', 'marta@halka.pl');
    await browser.fill('input[name=password]', 'demo-halka-2026');
    await browser.clickRole('button', 'Sign in');
    await browser.waitForUrl('/admin/halka');
  }, 120_000);

  afterAll(async () => {
    await browser.close();
  });

  it('AC17, AC18: the sticker sheet has 24 stickers with one guest address and no table in it, and printing is off for a local address', async () => {
    await browser.run('set', 'viewport', '1440', '900');
    await open('?template=sticker', 'A4 sheet of 24 stickers');
    const copies = await evalJs(`[...document.querySelectorAll('[data-qr-copy]')].map((e) => e.getAttribute('data-url'))`) as string[];
    expect(copies).toHaveLength(24);
    expect(new Set(copies).size).toBe(1);
    expect(copies[0]).toMatch(/^http:\/\/localhost:3000\/r\/halka$/);
    const codes = await evalJs(`[...new Set([...document.querySelectorAll('img.qr-code')].map((i) => i.getAttribute('src')))]`) as string[];
    expect(codes).toEqual(['/api/v1/restaurants/halka/qr?format=svg&size=640']);
    expect(await evalJs(`document.querySelector('[data-print-button]').disabled`)).toBe(true);
    expect(await browser.text('[data-print-blocked]')).toContain('Printing is switched off until then.');
  });

  it('table numbers: 41 is refused with a message and no labels; 3 gives three cards labelled Table 1 to Table 3', async () => {
    await open('?template=card&tables=41', 'Check the number of tables');
    expect(await browser.count('[data-table-label]')).toBe(0);
    expect(await evalJs(`document.querySelector('input[name=tables]').value`)).toBe('41');
    await open('?template=card&tables=3', 'Table 3');
    expect(await browser.count('.qr-sheet')).toBe(3);
    expect(await evalJs(`[...document.querySelectorAll('[data-table-label]')].map((e) => e.textContent)`)).toEqual(['Table 1', 'Table 2', 'Table 3']);
    expect(await evalJs(`[...new Set([...document.querySelectorAll('[data-qr-copy]')].map((e) => e.getAttribute('data-url')))]`)).toEqual(['http://localhost:3000/r/halka']);
  });

  it('AC21: no horizontal page scroll at 390 px and 1440 px for the tent, the sticker sheet and the cards', async () => {
    for (const [width, height] of [['390', '844'], ['1440', '900']] as const) {
      await browser.run('set', 'viewport', width, height);
      for (const [query, marker] of [['?template=tent', 'Fold along the dashed line'], ['?template=sticker&tables=40', '2 pages to print'], ['?template=card&tables=2', 'Table 2']] as const) {
        await open(query, marker);
        expect(await evalJs('document.documentElement.scrollWidth <= window.innerWidth'), `${width}px ${query}`).toBe(true);
      }
    }
  });
});
