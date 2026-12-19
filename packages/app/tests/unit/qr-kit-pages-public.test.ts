import { createElement, type FunctionComponent } from 'react';
import { prerender } from 'react-dom/static';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import QrPage from '@/app/(admin)/admin/[slug]/qr/page';
import { SESSION_COOKIE } from '@/server/auth';
import { loginAs } from './helpers';

// before any module reads the configuration: env() is read lazily and cached, and each test file has its own modules
vi.hoisted(() => { process.env.PUBLIC_BASE_URL = 'https://wine.example.com'; });

/**
 * Spec 2026-11-04-restaurant-operations, F4 (A29, R17): with a public https:// address the print button works, there is no
 * warning, and every copy of every template carries `PUBLIC_BASE_URL/r/{slug}`. The case without the address: qr-kit-pages.test.ts.
 */
type NextState = { headers: Map<string, string>; cookies: Map<string, string> };
const state = () => (globalThis as unknown as { __wmNext: NextState }).__wmNext;
type Page = FunctionComponent<{ params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string | string[]>> }>;

async function renderQr(search: Record<string, string | string[]> = {}): Promise<string> {
  state().headers.clear();
  state().headers.set('x-wine-lang', 'en');
  const { prelude } = await prerender(createElement(QrPage as unknown as Page, { params: Promise.resolve({ slug: 'halka' }), searchParams: Promise.resolve(search) }));
  return (await new Response(prelude).text()).replace(/<!-- -->/g, '');
}
const all = (h: string, re: RegExp) => [...h.matchAll(re)].map((m) => m[1]);

beforeAll(async () => {
  state().cookies.set(SESSION_COOKIE, (await loginAs('tomasz@halka.pl')).token);
});

describe('A29 QR kit with a public address', () => {
  it('the print button is enabled, nothing warns, and every copy of every template points to PUBLIC_BASE_URL/r/halka', async () => {
    for (const [template, copies] of [['tent', 2], ['sticker', 24], ['card', 1]] as const) {
      const h = await renderQr({ template });
      const button = /<button[^>]*data-print-button[^>]*>/.exec(h)?.[0] ?? '';
      expect(button, template).not.toMatch(/\bdisabled=""/);
      expect(h).not.toContain('data-print-blocked');
      expect(h).not.toContain('Not for printing');
      expect(h).toMatch(/class="qr-sheets grid gap-6" data-template/);
      expect(all(h, /data-qr-copy="true" data-url="([^"]+)"/g)).toEqual(Array(copies).fill('https://wine.example.com/r/halka'));
    }
  });
});
