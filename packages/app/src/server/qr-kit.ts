import { printedAddressProblem } from '@wine-match/core';

/**
 * The printable QR kit of A12 (screen A29, spec 2026-11-04-restaurant-operations, F4, R16–R18): which template, how many table
 * labels, and whether the page may print at all. Pure functions of the address bar and the stored public address; the page renders.
 */
export const QR_TEMPLATES = ['tent', 'sticker', 'card'] as const;
export type QrTemplate = (typeof QR_TEMPLATES)[number];

/** "Table 1…N" labels: text next to the code, never part of the address (Q15). */
export const QR_MAX_TABLES = 40;
/** A4 sheet of 45 × 45 mm stickers: 4 columns × 6 rows. */
export const STICKERS_PER_SHEET = 24;

export interface QrKitChoice {
  template: QrTemplate;
  /** 1…QR_MAX_TABLES, or null for no table labels */
  tables: number | null;
  /** the raw `tables` value when it was refused (shown back in the form), else null */
  tablesInvalid: string | null;
}

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/**
 * `?template=` (unknown or missing: the table tent, the layout A12 always printed) and `?tables=` (empty or missing: no labels;
 * anything but a whole number from 1 to 40 is refused, and the form shows it again with a message).
 */
export function parseQrKit(sp: Record<string, string | string[] | undefined>): QrKitChoice {
  const rawTemplate = one(sp.template);
  const template = QR_TEMPLATES.find((t) => t === rawTemplate) ?? 'tent';
  const rawTables = (one(sp.tables) ?? '').trim();
  if (rawTables === '') return { template, tables: null, tablesInvalid: null };
  if (!/^\d{1,3}$/.test(rawTables)) return { template, tables: null, tablesInvalid: rawTables.slice(0, 20) };
  const n = Number(rawTables);
  if (n < 1 || n > QR_MAX_TABLES) return { template, tables: null, tablesInvalid: rawTables };
  return { template, tables: n, tablesInvalid: null };
}

/**
 * The labels to print, one per printed copy: "Table 1"…"Table N", or a single `null` (one unlabelled copy). The sticker sheet
 * without tables is one full sheet of unlabelled stickers; with tables, one sticker per table.
 */
export function qrKitLabels(choice: Pick<QrKitChoice, 'template' | 'tables'>): Array<number | null> {
  if (choice.tables !== null) return Array.from({ length: choice.tables }, (_, i) => i + 1);
  return Array.from({ length: choice.template === 'sticker' ? STICKERS_PER_SHEET : 1 }, () => null);
}

/** Splits the copies into printed pages: 24 stickers on a sheet, one tent or card on a page. */
export function qrKitSheets<T>(template: QrTemplate, copies: readonly T[]): T[][] {
  const per = template === 'sticker' ? STICKERS_PER_SHEET : 1;
  const sheets: T[][] = [];
  for (let i = 0; i < copies.length; i += per) sheets.push(copies.slice(i, i + per));
  return sheets;
}

/**
 * Printing is switched off (R17) when PUBLIC_BASE_URL is not set or the stored address would not work for a guest's phone (the
 * production rule: localhost, an IP address, a local host, plain http). A code printed with it cannot be fixed afterwards.
 */
export const printBlocked = (e: { publicBaseUrl: string; publicBaseUrlIsDefault: boolean }): boolean =>
  e.publicBaseUrlIsDefault || printedAddressProblem(e.publicBaseUrl) !== null;

/** The address of A12 with a template and table count, for the template links and the form. */
export function qrKitHref(slug: string, template: QrTemplate, tables: number | null): string {
  const q = new URLSearchParams({ template });
  if (tables !== null) q.set('tables', String(tables));
  return `/admin/${slug}/qr?${q.toString()}`;
}
