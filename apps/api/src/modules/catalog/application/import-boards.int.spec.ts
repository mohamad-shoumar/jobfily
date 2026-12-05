import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { KyselyBoardImport } from '../infrastructure/kysely-board-import.js';
import { ImportBoards } from './import-boards.js';

/**
 * The made-up example list (src/testing/boards-example.csv): four boards, one per job site, the Lever
 * one hosted in the EU.
 */
const EXAMPLE = readFileSync(
  new URL('../../../testing/boards-example.csv', import.meta.url),
  'utf8',
);

describe('loading a list of boards into the catalog (real Postgres)', () => {
  let t: TestDatabase;
  let load: ImportBoards;

  beforeAll(async () => {
    t = await createTestDatabase();
    load = new ImportBoards(new KyselyBoardImport(t.db));
  });
  afterAll(async () => {
    await t?.destroy();
  });

  const boards = () =>
    t.db
      .selectFrom('boards')
      .innerJoin('companies', 'companies.id', 'boards.company_id')
      .select(['boards.ats', 'boards.slug', 'boards.state', 'boards.region', 'companies.name'])
      .orderBy('boards.id')
      .execute();
  const companyCount = async () =>
    (await t.db.selectFrom('companies').select('id').execute()).length;

  it('adds every board as active, so the daily fetch reads it, each with its company', async () => {
    expect(await load.execute(EXAMPLE)).toEqual({
      ok: true,
      read: 4,
      added: 4,
      existing: 0,
      rejected: [],
    });
    expect(await boards()).toEqual([
      {
        ats: 'greenhouse',
        slug: 'examplerobotics',
        state: 'active',
        region: 'global',
        name: 'Example Robotics',
      },
      { ats: 'lever', slug: 'Acme-Labs', state: 'active', region: 'eu', name: 'Acme Labs' },
      {
        ats: 'ashby',
        slug: 'northwind.io',
        state: 'active',
        region: 'global',
        name: 'Northwind, Inc.',
      },
      {
        ats: 'workable',
        slug: 'contoso-data',
        state: 'active',
        region: 'global',
        name: 'Contoso Data',
      },
    ]);
  });

  it('a second run adds nothing: not a board, not a company', async () => {
    const before = await companyCount();
    expect(await load.execute(EXAMPLE)).toEqual({
      ok: true,
      read: 4,
      added: 0,
      existing: 4,
      rejected: [],
    });
    expect(await boards()).toHaveLength(4);
    expect(await companyCount()).toBe(before);
  });

  it('never changes a board already stored: a dead board stays dead and keeps its company', async () => {
    await t.db
      .updateTable('boards')
      .set({ state: 'dead' })
      .where('slug', '=', 'examplerobotics')
      .execute();
    const result = await load.execute(
      'ats,slug,company\ngreenhouse,examplerobotics,Another Name For It\n',
    );
    expect(result).toMatchObject({ ok: true, added: 0, existing: 1 });
    expect((await boards())[0]).toMatchObject({
      slug: 'examplerobotics',
      state: 'dead',
      name: 'Example Robotics',
    });
  });

  it('a new board of a company already stored joins that company, found by its exact name', async () => {
    const before = await companyCount();
    const result = await load.execute(
      'ats,slug,company\ngreenhouse,acmelabs,Acme Labs\nlever,acme-two,Acme Labs\n',
    );
    expect(result).toMatchObject({ ok: true, added: 2 });
    expect(await companyCount()).toBe(before);
    const acme = (await boards()).filter((b) => b.name === 'Acme Labs');
    expect(acme.map((b) => b.slug)).toEqual(['Acme-Labs', 'acmelabs', 'acme-two']);
  });

  it('refuses bad lines with their numbers and loads the rest', async () => {
    const result = await load.execute(
      [
        'ats,slug,company',
        'smartrecruiters,fabrikam,Fabrikam',
        'greenhouse,fabrikam,Fabrikam',
        'greenhouse,fab/rikam,Fabrikam',
        'lever,fabrikam,',
        'greenhouse,fabrikam,Fabrikam',
      ].join('\n'),
    );
    expect(result).toEqual({
      ok: true,
      read: 1,
      added: 1,
      existing: 0,
      rejected: [
        {
          line: 2,
          reason: 'unknown ats "smartrecruiters" (one of greenhouse, ashby, lever, workable)',
        },
        { line: 4, reason: '"fab/rikam" is not a greenhouse slug' },
        { line: 5, reason: 'the company is empty' },
        { line: 6, reason: 'greenhouse/fabrikam is already on line 3' },
      ],
    });
    expect((await boards()).filter((b) => b.name === 'Fabrikam')).toHaveLength(1);
  });

  it('a file whose first line is not the header loads nothing', async () => {
    const before = await boards();
    expect(await load.execute('greenhouse,wingtip,Wingtip\n')).toEqual({
      ok: false,
      reason: 'the first line must be "ats,slug,company" or "ats,slug,company,region"',
    });
    expect(await boards()).toEqual(before);
  });

  it('stores each board with the region its line gives; a board already stored keeps its own', async () => {
    const result = await load.execute(
      [
        'ats,slug,company,region',
        'lever,adventureworks,Adventure Works,eu',
        'lever,adventureworks-labs,Adventure Works,',
        'lever,Acme-Labs,Acme Labs,',
        'greenhouse,acmelabs,Acme Labs,',
      ].join('\n'),
    );
    expect(result).toMatchObject({ ok: true, read: 4, added: 2, existing: 2, rejected: [] });
    const regions = Object.fromEntries(
      (await boards()).map((b) => [`${b.ats}/${b.slug}`, b.region]),
    );
    expect(regions).toMatchObject({
      'lever/adventureworks': 'eu',
      'lever/adventureworks-labs': 'global',
      'lever/Acme-Labs': 'eu',
      'greenhouse/acmelabs': 'global',
    });

    await load.execute('ats,slug,company,region\nlever,adventureworks-labs,Adventure Works,eu\n');
    expect((await boards()).find((b) => b.slug === 'adventureworks-labs')?.region).toBe('global');
  });

  it('a region line that is refused loads nothing for that board', async () => {
    const result = await load.execute(
      'ats,slug,company,region\ngreenhouse,proseware,Proseware,eu\n',
    );
    expect(result).toEqual({
      ok: true,
      read: 0,
      added: 0,
      existing: 0,
      rejected: [{ line: 2, reason: 'region "eu" is only for Lever boards (api.eu.lever.co)' }],
    });
    expect((await boards()).some((b) => b.slug === 'proseware')).toBe(false);
  });

  it('two loads of one list at once add each board and each company once', async () => {
    const list = [
      'ats,slug,company',
      ...Array.from({ length: 40 }, (_, i) => `lever,tailspin-${i},Tailspin ${i % 5}`),
    ].join('\n');
    const results = await Promise.all([load.execute(list), load.execute(list)]);
    const added = results.map((r) => (r.ok ? r.added : -1)).sort();
    expect(added).toEqual([0, 40]);
    const tailspin = (await boards()).filter((b) => b.name.startsWith('Tailspin '));
    expect(tailspin).toHaveLength(40);
    expect(new Set(tailspin.map((b) => b.name)).size).toBe(5);
    const companies = await t.db
      .selectFrom('companies')
      .select('name')
      .where('name', 'like', 'Tailspin %')
      .execute();
    expect(companies).toHaveLength(5);
  });

  it('a list longer than one batch (1,200 boards) loads whole', async () => {
    const list = [
      'ats,slug,company',
      ...Array.from({ length: 1200 }, (_, i) => `workable,litware-${i},Litware ${i}`),
    ].join('\n');
    expect(await load.execute(list)).toMatchObject({ ok: true, read: 1200, added: 1200 });
    expect(await load.execute(list)).toMatchObject({ ok: true, added: 0, existing: 1200 });
  });
});
