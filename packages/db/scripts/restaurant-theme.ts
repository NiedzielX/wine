/**
 * Operator command logic: sets or clears the guest-page theme and the demo mark of one restaurant
 * (spec 2026-12-04-il-padrino-tenant, R4/R6). Like restaurant-bootstrap.ts it is kept apart from the thin entry point
 * (set-restaurant-theme.ts): `run` takes the arguments, the environment and the one dependency that touches the database.
 * Operator commands may write through MikroORM directly (AGENTS.md §1.3); the value is still checked by the schema from core.
 */
import { parseArgs } from 'node:util';
import type { MikroORM } from '@mikro-orm/postgresql';
import { DEFAULT_RESTAURANT_SETTINGS, restaurantThemeSchema, type RestaurantTheme } from '@wine-match/core';
import { RestaurantEntity } from '../src/entities';

export interface ThemeDeps {
  openOrm: () => Promise<MikroORM>;
}

export type ThemeInput = { slug: string } & ({ clear: true } | { clear: false; theme: RestaurantTheme });

const USAGE = [
  'Usage: npm run restaurant:theme -- --slug <slug> --accent <wine|dusty-blue> --header <wine-deep|graphite>',
  '         --heading-font <default|serif-italic> [--demo-since YYYY-MM-DD]',
  '       npm run restaurant:theme -- --slug <slug> --clear'
].join('\n');

const OPTIONS = {
  slug: { type: 'string' },
  accent: { type: 'string' },
  header: { type: 'string' },
  'heading-font': { type: 'string' },
  'demo-since': { type: 'string' },
  clear: { type: 'boolean' }
} as const;

/** Validates the arguments and returns every problem at once (nothing here touches the database). */
export function parseInput(argv: string[]): { input: ThemeInput | null; errors: string[] } {
  let values: Record<string, string | boolean | undefined>;
  try {
    values = parseArgs({ args: argv, options: OPTIONS, strict: true, allowPositionals: false }).values;
  } catch (e) {
    return { input: null, errors: [`${e instanceof Error ? e.message : String(e)}\n${USAGE}`] };
  }
  const slug = typeof values.slug === 'string' ? values.slug.trim() : '';
  const errors: string[] = slug ? [] : ['--slug is required.'];
  if (values.clear === true) {
    if (['accent', 'header', 'heading-font', 'demo-since'].some((k) => values[k] !== undefined)) errors.push(`--clear takes no other option than --slug.\n${USAGE}`);
    return { input: errors.length ? null : { slug, clear: true }, errors };
  }
  const raw = { accent: values.accent, header: values.header, headingFont: values['heading-font'], ...(values['demo-since'] !== undefined ? { demoSince: values['demo-since'] } : {}) };
  const parsed = restaurantThemeSchema.safeParse(raw);
  if (!parsed.success) {
    const flag: Record<string, string> = { accent: '--accent', header: '--header', headingFont: '--heading-font', demoSince: '--demo-since' };
    for (const i of parsed.error.issues) errors.push(`${flag[String(i.path[0])] ?? String(i.path[0])}: ${i.message}`);
  }
  return { input: errors.length || !parsed.success ? null : { slug, clear: false, theme: parsed.data }, errors };
}

export async function run(argv: string[], deps: ThemeDeps): Promise<number> {
  const { input, errors } = parseInput(argv);
  if (!input) {
    for (const message of errors) console.error(`Error: ${message}`);
    return 1;
  }
  let orm: MikroORM | undefined;
  try {
    orm = await deps.openOrm();
    const em = orm.em.fork();
    const r = await em.findOne(RestaurantEntity, { slug: input.slug });
    if (!r) {
      console.error(`Error: no restaurant with slug "${input.slug}". Nothing was saved.`);
      return 1;
    }
    const { theme: _old, ...rest } = { ...DEFAULT_RESTAURANT_SETTINGS, ...r.settings };
    r.settings = input.clear ? rest : { ...rest, theme: input.theme };
    await em.flush();
    if (input.clear) console.log(`Cleared the theme of "${input.slug}": the guest page has the Wine Match look and no demo mark.`);
    else console.log(`Theme of "${input.slug}": accent ${input.theme.accent}, header ${input.theme.header}, headings ${input.theme.headingFont}${input.theme.demoSince ? `, demo since ${input.theme.demoSince} (noindex, "DEMO · BeyondWine")` : ', not a demo'}.`);
    return 0;
  } catch (e) {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    await orm?.close(true);
  }
}
