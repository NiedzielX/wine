import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseInput, run } from '../scripts/restaurant-theme';

// spec 2026-12-04-il-padrino-tenant, R4 / R6 / AC6: restaurant:theme without a database
const GOOD = ['--slug', 'il-padrino', '--accent', 'dusty-blue', '--header', 'graphite', '--heading-font', 'serif-italic', '--demo-since', '2026-12-04'];

describe('restaurant:theme without a database', () => {
  let err: string[];
  const openOrm = vi.fn(async () => { throw new Error('the ORM must not be opened for invalid input'); });
  beforeEach(() => {
    err = [];
    openOrm.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation((...a) => { err.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  it('reads a full theme with the demo date, and without it', () => {
    expect(parseInput(GOOD)).toEqual({ input: { slug: 'il-padrino', clear: false, theme: { accent: 'dusty-blue', header: 'graphite', headingFont: 'serif-italic', demoSince: '2026-12-04' } }, errors: [] });
    expect(parseInput(GOOD.slice(0, -2)).input).toEqual({ slug: 'il-padrino', clear: false, theme: { accent: 'dusty-blue', header: 'graphite', headingFont: 'serif-italic' } });
  });

  it('reads --clear', () => {
    expect(parseInput(['--slug', 'il-padrino', '--clear'])).toEqual({ input: { slug: 'il-padrino', clear: true }, errors: [] });
  });

  it.each([
    ['a colour outside the list', ['--accent', '#6c9bae'], '--accent'],
    ['an unknown header', ['--header', 'black'], '--header'],
    ['an unknown font', ['--heading-font', 'comic'], '--heading-font'],
    ['a demo date that is not a date', ['--demo-since', 'jutro'], '--demo-since']
  ])('exits 1 on %s, names the option and never opens the ORM', async (_label, [flag, value], named) => {
    const args = [...GOOD];
    args[args.indexOf(flag) + 1] = value;
    expect(await run(args, { openOrm })).toBe(1);
    expect(err.join('\n')).toContain(named);
    expect(openOrm).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown option', [...GOOD, '--logo', 'x.png']],
    ['no slug', GOOD.slice(2)],
    ['--clear with a colour', ['--slug', 'il-padrino', '--clear', '--accent', 'wine']],
    ['a missing colour', ['--slug', 'il-padrino', '--header', 'graphite', '--heading-font', 'default']]
  ])('exits 1 on %s and never opens the ORM', async (_label, args) => {
    expect(await run(args, { openOrm })).toBe(1);
    expect(openOrm).not.toHaveBeenCalled();
  });
});
