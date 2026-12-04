import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { get, HALKA, halkaSommelier } from './boundaries';

/**
 * The guest-page theme and the BeyondWine mark (spec 2026-12-04-il-padrino-tenant, R4–R6), set by the real operator command
 * `npm run restaurant:theme` on Halka. Files run one at a time (vitest.e2e.config.ts), and `afterAll` clears the theme, so the
 * other files see Halka as before. Plain HTTP against the built app: no browser needed.
 */
const rootDir = fileURLToPath(new URL('../../../..', import.meta.url));
const base = () => inject('e2e').baseUrl;

function theme(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('npm', ['run', 'restaurant:theme', '-w', '@wine-match/db', '--', '--slug', HALKA, ...args], { cwd: rootDir, env: { ...process.env, DATABASE_URL: inject('e2e').databaseUrl } }, (error, stdout, stderr) => {
      if (error) reject(new Error(`restaurant:theme failed:\n${stdout}${stderr}`));
      else resolve();
    });
  });
}

const page = async (path: string) => {
  const res = await fetch(`${base()}${path}`);
  expect(res.status).toBe(200);
  return res.text();
};
const PADRINO = ['--accent', 'dusty-blue', '--header', 'graphite', '--heading-font', 'serif-italic'];
const noindex = /<meta name="robots" content="noindex, nofollow"/;

describe('restaurant theme and the BeyondWine mark', () => {
  afterAll(async () => { await theme(['--clear']); });

  it('without a theme the guest page keeps the Wine Match look and shows the BeyondWine mark, also in the dashboard', async () => {
    const html = await page(`/r/${HALKA}`);
    expect(html).toContain('data-brand-mark="brand"');
    expect(html).toContain('>BeyondWine<');
    expect(html).not.toContain('DEMO · BeyondWine');
    expect(html).not.toContain('--color-wine:');
    expect(html).not.toContain('data-theme-heading="');
    expect(html).toContain('<meta name="theme-color" content="#3b0f1c"');
    expect(html).not.toMatch(noindex);
    const panel = await get(await halkaSommelier(), `/admin/${HALKA}`);
    expect(panel.status).toBe(200);
    expect(await panel.text()).toContain('>BeyondWine<');
  });

  it('a restaurant in demo mode has its colours, italic headings, the DEMO mark in both languages and is not indexed', async () => {
    await theme([...PADRINO, '--demo-since', '2026-12-04']);
    for (const path of [`/r/${HALKA}`, `/r/${HALKA}?lang=pl`, `/r/${HALKA}/menu?lang=en`]) {
      const html = await page(path);
      expect(html).toContain('--color-wine:#3f6878');
      expect(html).toContain('--color-wine-deep:#2b2e38');
      expect(html).toContain('data-theme-heading="serif-italic"');
      expect(html).toContain('data-brand-mark="demo"');
      expect(html).toContain('DEMO · BeyondWine');
      expect(html).toContain('<meta name="theme-color" content="#2b2e38"');
      expect(html).toMatch(noindex);
    }
  });

  it('after the demo mark is taken off the theme stays, the mark is BeyondWine and the page may be indexed', async () => {
    await theme(PADRINO);
    const html = await page(`/r/${HALKA}`);
    expect(html).toContain('--color-wine:#3f6878');
    expect(html).toContain('data-brand-mark="brand"');
    expect(html).not.toContain('DEMO · BeyondWine');
    expect(html).not.toMatch(noindex);
  });
});
