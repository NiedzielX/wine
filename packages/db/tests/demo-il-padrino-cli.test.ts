import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PASSWORD } from '@wine-match/core';
import { DEMO_OWNER, maskEmail, parseInput, run, type DemoDeps } from '../scripts/demo-il-padrino';

// demo:il-padrino without a database: argument and environment checks, the demo-owner fallback, nothing secret printed
const DB = 'postgres://user:db-secret-pw@db.example.com:5432/demo';

describe('demo:il-padrino without a database', () => {
  let err: string[];
  const openOrm = vi.fn(async () => { throw new Error('the ORM must not be opened for invalid input'); });
  const readFile = vi.fn(() => new TextEncoder().encode('dish,wine,role\nA,B,primary\n'));
  const deps: DemoDeps = { openOrm: openOrm as unknown as DemoDeps['openOrm'], readFile, importFileParser: { parse: async () => { throw new Error('not used'); } } };
  beforeEach(() => {
    err = [];
    openOrm.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation((...a) => { err.push(a.join(' ')); });
  });
  afterEach(() => vi.restoreAllMocks());

  it('uses the private owner when DEMO_OWNER_EMAIL is set, with or without a password', () => {
    expect(parseInput([], { DATABASE_URL: DB, DEMO_OWNER_EMAIL: ' Owner@Example.com ', USER_PASSWORD: 'a long passphrase' }))
      .toEqual({ owner: { email: 'owner@example.com', name: 'Il Padrino', password: 'a long passphrase', demo: false }, errors: [] });
    expect(parseInput([], { DATABASE_URL: DB, DEMO_OWNER_EMAIL: 'owner@example.com' }).owner).toMatchObject({ password: '', demo: false });
  });

  it('falls back to the demo owner with the public demo password when both variables are missing', () => {
    expect(parseInput([], { DATABASE_URL: DB })).toEqual({ owner: { ...DEMO_OWNER, password: DEMO_PASSWORD, demo: true }, errors: [] });
  });

  it('allows the demo owner in production only with ALLOW_DEMO_DATA=true; a private owner needs no flag; warns without NODE_ENV', () => {
    expect(parseInput([], { DATABASE_URL: DB, NODE_ENV: 'production', ALLOW_DEMO_DATA: 'true' }).owner).toMatchObject({ demo: true });
    expect(parseInput([], { DATABASE_URL: DB, NODE_ENV: 'production', DEMO_OWNER_EMAIL: 'owner@example.com' }).owner).toMatchObject({ demo: false });
    const warn = vi.fn();
    expect(parseInput([], { DATABASE_URL: DB }, warn).owner).toMatchObject({ demo: true });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('NODE_ENV is not set'));
  });

  it.each([
    ['no DATABASE_URL', [], { DEMO_OWNER_EMAIL: 'owner@example.com' }, 'DATABASE_URL is not set'],
    ['a password without an e-mail', [], { DATABASE_URL: DB, USER_PASSWORD: 'a long passphrase' }, 'set both'],
    ['an invalid e-mail', [], { DATABASE_URL: DB, DEMO_OWNER_EMAIL: 'not-an-email' }, 'DEMO_OWNER_EMAIL must be a valid'],
    ['a short password', [], { DATABASE_URL: DB, DEMO_OWNER_EMAIL: 'owner@example.com', USER_PASSWORD: 'short' }, 'at least 12'],
    ['an argument', ['--slug', 'halka'], { DATABASE_URL: DB }, 'Usage'],
    ['the demo owner in production without ALLOW_DEMO_DATA', [], { DATABASE_URL: DB, NODE_ENV: 'production' }, 'PUBLIC password'],
    ['the demo owner in a typo environment', [], { DATABASE_URL: DB, NODE_ENV: 'prod', ALLOW_DEMO_DATA: 'yes' }, 'PUBLIC password']
  ])('exits 1 on %s and never opens the ORM', async (_label, argv, env, message) => {
    expect(await run(argv, env, deps)).toBe(1);
    expect(err.join('\n')).toContain(message);
    expect(openOrm).not.toHaveBeenCalled();
  });

  it('stops on an invalid pairs file before opening the database, without printing secrets', async () => {
    const bad: DemoDeps = { ...deps, readFile: () => new TextEncoder().encode('dish,wine\nA,B\n') };
    expect(await run([], { DATABASE_URL: DB, DEMO_OWNER_EMAIL: 'owner@example.com', USER_PASSWORD: 'a long passphrase' }, bad)).toBe(1);
    expect(err.join('\n')).toContain('Missing column "role"');
    expect(openOrm).not.toHaveBeenCalled();
    for (const secret of ['db-secret-pw', 'a long passphrase', 'owner@example.com']) expect(err.join('\n')).not.toContain(secret);
  });

  it('masks the e-mail and redacts secrets from a database error', async () => {
    const failing: DemoDeps = { ...deps, openOrm: async () => { throw new Error(`connect ${DB} as owner@example.com failed`); } };
    expect(await run([], { DATABASE_URL: DB, DEMO_OWNER_EMAIL: 'owner@example.com' }, failing)).toBe(1);
    const text = err.join('\n');
    expect(text).not.toContain('db-secret-pw');
    expect(text).not.toContain('owner@example.com');
    expect(text).toContain('o***@example.com');
  });

  it('masks addresses', () => {
    expect(maskEmail('anna.nowak@example.com')).toBe('a***@example.com');
    expect(maskEmail('broken')).toBe('***');
  });
});
