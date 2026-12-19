import { describe, expect, it } from 'vitest';
import { guestUrl, qrPng, qrSvg } from '@/server/qr';
import { parseQrKit, printBlocked, QR_MAX_TABLES, qrKitHref, qrKitLabels, qrKitSheets, STICKERS_PER_SHEET } from '@/server/qr-kit';

/** Spec 2026-11-04-restaurant-operations, F4 (A29, R16–R18): the choice read from the address bar and the rule that blocks printing. */
describe('QR kit: template and table labels from the address', () => {
  it('reads the three templates; anything else (or nothing) is the table tent A12 always printed', () => {
    expect(parseQrKit({ template: 'sticker' }).template).toBe('sticker');
    expect(parseQrKit({ template: 'card' }).template).toBe('card');
    expect(parseQrKit({ template: 'tent' }).template).toBe('tent');
    for (const template of [undefined, '', 'STICKER', 'pdf', 'constructor', '__proto__']) expect(parseQrKit({ template }).template).toBe('tent');
    expect(parseQrKit({ template: ['card', 'sticker'] }).template).toBe('card');
  });

  it('takes 1 to 40 tables; an empty field means no labels', () => {
    expect(parseQrKit({})).toEqual({ template: 'tent', tables: null, tablesInvalid: null });
    expect(parseQrKit({ tables: '' })).toEqual({ template: 'tent', tables: null, tablesInvalid: null });
    expect(parseQrKit({ tables: '  ' }).tablesInvalid).toBeNull();
    expect(parseQrKit({ tables: '1' }).tables).toBe(1);
    expect(parseQrKit({ tables: ' 12 ' }).tables).toBe(12);
    expect(parseQrKit({ tables: String(QR_MAX_TABLES) }).tables).toBe(40);
    expect(parseQrKit({ tables: '040' }).tables).toBe(40);
  });

  it('refuses 0, 41, fractions, signs, words and huge numbers, and keeps what was typed (shortened) for the form', () => {
    for (const tables of ['0', '41', '999', '3.5', '-2', '+3', '1e1', 'ten', '0x10', '12345678901234567890']) {
      const c = parseQrKit({ template: 'card', tables });
      expect(c.tables, tables).toBeNull();
      expect(c.tablesInvalid, tables).toBe(tables.slice(0, 20));
      expect(c.template).toBe('card');
    }
    expect(parseQrKit({ tables: 'x'.repeat(500) }).tablesInvalid).toHaveLength(20);
  });
});

describe('QR kit: copies and pages', () => {
  it('without tables: one full sheet of 24 stickers, one tent, one card, all without a label', () => {
    expect(qrKitLabels({ template: 'sticker', tables: null })).toEqual(Array(STICKERS_PER_SHEET).fill(null));
    expect(STICKERS_PER_SHEET).toBe(24);
    expect(qrKitLabels({ template: 'tent', tables: null })).toEqual([null]);
    expect(qrKitLabels({ template: 'card', tables: null })).toEqual([null]);
  });

  it('with N tables: one copy per table, numbered 1…N, 24 stickers on a page and one tent or card on a page', () => {
    const forty = qrKitLabels({ template: 'sticker', tables: 40 });
    expect(forty).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(qrKitSheets('sticker', forty).map((s) => s.length)).toEqual([24, 16]);
    expect(qrKitSheets('sticker', qrKitLabels({ template: 'sticker', tables: 24 })).length).toBe(1);
    expect(qrKitSheets('tent', qrKitLabels({ template: 'tent', tables: 3 }))).toEqual([[1], [2], [3]]);
    expect(qrKitSheets('card', qrKitLabels({ template: 'card', tables: 1 }))).toEqual([[1]]);
  });

  it('links keep the table count and never carry anything else', () => {
    expect(qrKitHref('halka', 'card', null)).toBe('/admin/halka/qr?template=card');
    expect(qrKitHref('halka', 'sticker', 12)).toBe('/admin/halka/qr?template=sticker&tables=12');
  });
});

describe('QR kit: printing is switched off for an address a guest cannot open (R17)', () => {
  it('blocks the default address, localhost, an IP address and plain http; allows a public https address', () => {
    expect(printBlocked({ publicBaseUrl: 'http://localhost:3000', publicBaseUrlIsDefault: true })).toBe(true);
    expect(printBlocked({ publicBaseUrl: 'https://localhost', publicBaseUrlIsDefault: false })).toBe(true);
    expect(printBlocked({ publicBaseUrl: 'http://192.168.1.20:3000', publicBaseUrlIsDefault: false })).toBe(true);
    expect(printBlocked({ publicBaseUrl: 'https://wine.lan', publicBaseUrlIsDefault: false })).toBe(true);
    expect(printBlocked({ publicBaseUrl: 'http://wine.example.com', publicBaseUrlIsDefault: false })).toBe(true);
    expect(printBlocked({ publicBaseUrl: 'https://wine.example.com', publicBaseUrlIsDefault: false })).toBe(false);
  });

  it('the code is black on white: the SVG and the PNG use no other colour', async () => {
    const svg = await qrSvg(guestUrl('halka'), 256);
    const colours = new Set([...svg.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase().slice(0, 7)));
    expect([...colours].sort()).toEqual(['#000000', '#ffffff']);
    const png = await qrPng(guestUrl('halka'), 256);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
  });
});
