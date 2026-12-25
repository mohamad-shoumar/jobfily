import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// The layer rules live in eslint.config.js. This proves they bite, so a config change can't quietly switch them off.
const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const eslint = new ESLint({ cwd: root });

/** The rules that draw the layer lines. A parse error (ruleId null) is kept too, so a broken sample can't pass as "allowed". */
const LAYER_RULES = new Set([
  'no-restricted-imports',
  'no-restricted-globals',
  'no-restricted-syntax',
  null,
]);

/** Every layer-rule message for `code` as if it were the file at `path`, as "rule: message". */
async function errorsFor(path: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(root, path) });
  return result!.messages
    .filter((m) => LAYER_RULES.has(m.ruleId))
    .map((m) => `${m.ruleId ?? 'parse error'}: ${m.message}`);
}

/** Layer-rule messages across the real files matching `globs`, as "file:line rule". */
async function crossingsIn(globs: string[]): Promise<string[]> {
  const results = await eslint.lintFiles(globs);
  return results.flatMap((r) =>
    r.messages
      .filter((m) => LAYER_RULES.has(m.ruleId))
      .map((m) => `${r.filePath}:${m.line} ${m.ruleId ?? 'parse error'}: ${m.message}`),
  );
}

// The first case loads ESLint and the whole config: seconds on a busy machine.
describe('clean-architecture layer rules', { timeout: 30_000 }, () => {
  it('domain code may not import NestJS', async () => {
    expect(
      await errorsFor(
        'apps/api/src/modules/catalog/domain/x.ts',
        "import { Injectable } from '@nestjs/common';\nexport const a = Injectable;\n",
      ),
    ).toHaveLength(1);
  });

  it('domain code may not touch the database', async () => {
    expect(
      await errorsFor(
        'apps/api/src/modules/catalog/domain/x.ts',
        "import { sql } from 'kysely';\nexport const a = sql;\n",
      ),
    ).toHaveLength(1);
  });

  it('application code may not import an adapter from infrastructure', async () => {
    expect(
      await errorsFor(
        'apps/api/src/modules/catalog/application/x.ts',
        "import { A } from '../infrastructure/a.js';\nexport const a = A;\n",
      ),
    ).toHaveLength(1);
  });

  it('infrastructure may implement an application port', async () => {
    expect(
      await errorsFor(
        'apps/api/src/modules/catalog/infrastructure/x.ts',
        "import type { P } from '../application/p.js';\nexport type A = P;\n",
      ),
    ).toHaveLength(0);
  });

  it('domain code may not reach the database module through a relative path', async () => {
    expect(
      await errorsFor(
        'apps/api/src/modules/catalog/domain/x.ts',
        "import type { Database } from '../../../database/database.js';\nexport type A = Database;\n",
      ),
    ).toHaveLength(1);
  });

  it('application code may not reach the database module either', async () => {
    expect(
      await errorsFor(
        'apps/api/src/modules/catalog/application/x.ts',
        "import type { Database } from '../../../database/database.js';\nexport type A = Database;\n",
      ),
    ).toHaveLength(1);
  });

  describe('platform (health, queue) is shared by every context, so it may not import any of them', () => {
    it.each(['domain', 'application', 'infrastructure', 'interface'])(
      'platform %s code may not import another context',
      async (layer) => {
        expect(
          await errorsFor(
            `apps/api/src/modules/platform/${layer}/x.ts`,
            "import { A } from '../../catalog/application/a.js';\nexport const a = A;\n",
          ),
        ).toContainEqual(expect.stringMatching(/platform\/ .* must not import catalog\//));
      },
    );

    it('platform code may still import src/shared', async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/platform/interface/x.ts',
          "import { systemClock } from '../../../shared/clock.js';\nexport const a = systemClock;\n",
        ),
      ).toHaveLength(0);
    });

    it('no file in modules/platform imports another context today', async () => {
      expect(await crossingsIn(['apps/api/src/modules/platform/**/*.ts'])).toEqual([]);
    });
  });

  describe('no I/O in domain/ or application/, by any route (review 2026-12-01, finding 8)', () => {
    const domain = 'apps/api/src/modules/catalog/domain/x.ts';

    it("domain code may not import the bare 'fs', not only 'node:fs'", async () => {
      expect(
        await errorsFor(
          domain,
          "import { readFileSync } from 'fs';\nexport const a = readFileSync;\n",
        ),
      ).toEqual([
        expect.stringMatching(/^no-restricted-imports: .*I\/O belongs in infrastructure/),
      ]);
    });

    it("domain code may not import the bare 'http', not only 'node:http'", async () => {
      expect(
        await errorsFor(domain, "import { request } from 'http';\nexport const a = request;\n"),
      ).toEqual([
        expect.stringMatching(/^no-restricted-imports: .*I\/O belongs in infrastructure/),
      ]);
    });

    it("platform's own import rules keep the bare-builtin ban (its block replaces the layer's)", async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/platform/application/x.ts',
          "import { promises } from 'fs';\nexport const a = promises;\n",
        ),
      ).toEqual([
        expect.stringMatching(/^no-restricted-imports: .*I\/O belongs in infrastructure/),
      ]);
    });

    it('domain code may not import an HTTP client library such as undici', async () => {
      expect(
        await errorsFor(domain, "import { request } from 'undici';\nexport const a = request;\n"),
      ).toEqual([
        expect.stringMatching(/^no-restricted-imports: .*HTTP clients belong in infrastructure/),
      ]);
    });

    it('domain code may not call the global fetch()', async () => {
      expect(
        await errorsFor(domain, "export const a = () => fetch('https://boards.greenhouse.io');\n"),
      ).toEqual([expect.stringMatching(/^no-restricted-globals: .*fetch/)]);
    });

    it('domain code may not reach fetch through globalThis either', async () => {
      expect(
        await errorsFor(
          domain,
          "export const a = () => globalThis.fetch('https://boards.greenhouse.io');\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-syntax: .*globalThis/)]);
    });

    it('application code may not call the global fetch() (use the HttpClient port)', async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/catalog/application/x.ts',
          "export const a = () => fetch('https://boards.greenhouse.io');\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-globals: .*fetch/)]);
    });

    it('domain code may not read process.env', async () => {
      expect(await errorsFor(domain, 'export const a = process.env.DATABASE_URL;\n')).toEqual([
        expect.stringMatching(/^no-restricted-globals: .*process/),
      ]);
    });

    it('domain code may not read the clock with new Date() (time comes from a Clock)', async () => {
      expect(await errorsFor(domain, 'export const a = () => new Date();\n')).toEqual([
        expect.stringMatching(/^no-restricted-syntax: .*Clock/),
      ]);
    });

    it('application code may not read the clock with Date.now()', async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/catalog/application/x.ts',
          'export const a = () => Date.now();\n',
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-syntax: .*Clock/)]);
    });

    it('domain code may not read the clock with Date() called as a function', async () => {
      expect(await errorsFor(domain, 'export const a = () => Date();\n')).toEqual([
        expect.stringMatching(/^no-restricted-syntax: .*Clock/),
      ]);
    });

    it('domain code may not read the clock through globalThis.Date', async () => {
      expect(await errorsFor(domain, 'export const a = () => new globalThis.Date();\n')).toEqual([
        expect.stringMatching(/^no-restricted-syntax: .*globalThis/),
      ]);
    });

    it('domain code may still build a date from a value, e.g. new Date(posting.published)', async () => {
      expect(
        await errorsFor(
          domain,
          'export const a = (posting: { published: string }) => new Date(posting.published);\n',
        ),
      ).toEqual([]);
    });

    it("application code may not load a module at run time with import('kysely')", async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/catalog/application/x.ts',
          "export const a = async () => (await import('kysely')).sql;\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-syntax: .*import\(\)/)]);
    });

    it('domain code may not load a module at run time with import() either', async () => {
      expect(await errorsFor(domain, "export const a = () => import('node:fs');\n")).toEqual([
        expect.stringMatching(/^no-restricted-syntax: .*import\(\)/),
      ]);
    });

    it('application code may not import the config module (a NestJS module that reads the environment)', async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/catalog/application/x.ts',
          "import { ConfigModule } from '../../../config/config.module.js';\nexport const a = ConfigModule;\n",
        ),
      ).toContainEqual(expect.stringMatching(/^no-restricted-imports: .*config\//));
    });

    it('domain code may not import config either, not even its types', async () => {
      expect(
        await errorsFor(
          domain,
          "import type { AppConfig } from '../../../config/config.js';\nexport type A = AppConfig;\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-imports: .*config/)]);
    });

    it('application code may not import any NestJS module file, e.g. the app root module', async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/catalog/application/x.ts',
          "import { ApiModule } from '../../../api.module.js';\nexport const a = ApiModule;\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-imports: .*NestJS module/)]);
    });

    it('a domain folder that happens to be named config is still allowed', async () => {
      expect(
        await errorsFor(domain, "import { a as b } from './config/a.js';\nexport const a = b;\n"),
      ).toEqual([]);
    });

    it('domain code may still hash with node:crypto (pure, no I/O)', async () => {
      expect(
        await errorsFor(
          domain,
          "import { createHash } from 'node:crypto';\nexport const a = createHash;\n",
        ),
      ).toEqual([]);
    });

    it('a domain folder that happens to be named http is not mistaken for node:http', async () => {
      expect(
        await errorsFor(domain, "import { a as b } from './http/a.js';\nexport const a = b;\n"),
      ).toEqual([]);
    });
  });

  describe('src/shared/ is imported by every layer, so it gets the domain rules (review 2026-12-01, finding 8)', () => {
    const shared = 'apps/api/src/shared/x.ts';

    it('shared code may not import NestJS', async () => {
      expect(
        await errorsFor(
          shared,
          "import { Injectable } from '@nestjs/common';\nexport const a = Injectable;\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-imports: .*Framework/)]);
    });

    it('shared code may not import any context, so domain cannot reach one through it', async () => {
      expect(
        await errorsFor(
          shared,
          "import type { Posting } from '../modules/catalog/domain/posting.js';\nexport type A = Posting;\n",
        ),
      ).toEqual([
        expect.stringMatching(/^no-restricted-imports: .*src\/shared\/ .* must not import/),
      ]);
    });

    it('shared code may not touch the database', async () => {
      expect(
        await errorsFor(
          shared,
          "import type { Database } from '../database/database.js';\nexport type A = Database;\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-imports: .*Database access/)]);
    });

    it('shared code may not import src/config', async () => {
      expect(
        await errorsFor(
          shared,
          "import { loadConfig } from '../config/config.js';\nexport const a = loadConfig;\n",
        ),
      ).toEqual([expect.stringMatching(/^no-restricted-imports: .*config\//)]);
    });

    it("shared code may not import the bare 'fs'", async () => {
      expect(
        await errorsFor(
          shared,
          "import { readFileSync } from 'fs';\nexport const a = readFileSync;\n",
        ),
      ).toEqual([
        expect.stringMatching(/^no-restricted-imports: .*I\/O belongs in infrastructure/),
      ]);
    });

    it('shared code may not read process.env', async () => {
      expect(await errorsFor(shared, 'export const a = process.env.DATABASE_URL;\n')).toEqual([
        expect.stringMatching(/^no-restricted-globals: .*process/),
      ]);
    });

    it('shared code other than clock.ts may not read the clock', async () => {
      expect(await errorsFor(shared, 'export const a = () => new Date();\n')).toEqual([
        expect.stringMatching(/^no-restricted-syntax: .*Clock/),
      ]);
    });

    it('src/shared/clock.ts is the one place allowed to read the clock', async () => {
      expect(
        await errorsFor(
          'apps/api/src/shared/clock.ts',
          'export const now = () => new Date();\nexport const ms = () => Date.now();\n',
        ),
      ).toEqual([]);
    });

    it('src/shared/clock.ts keeps every other rule: no fetch, no import()', async () => {
      expect(
        await errorsFor(
          'apps/api/src/shared/clock.ts',
          "export const a = () => fetch('https://time.example');\nexport const b = () => import('kysely');\n",
        ),
      ).toEqual([
        expect.stringMatching(/^no-restricted-globals: .*fetch/),
        expect.stringMatching(/^no-restricted-syntax: .*import\(\)/),
      ]);
    });

    it('domain code may import src/shared (the Clock port)', async () => {
      expect(
        await errorsFor(
          'apps/api/src/modules/catalog/domain/x.ts',
          "import type { Clock } from '../../../shared/clock.js';\nexport type A = Clock;\n",
        ),
      ).toEqual([]);
    });
  });

  it('no real file in domain/, application/ or src/shared/ breaks a layer rule today', async () => {
    expect(
      await crossingsIn([
        'apps/api/src/modules/*/domain/**/*.ts',
        'apps/api/src/modules/*/application/**/*.ts',
        'apps/api/src/shared/**/*.ts',
      ]),
    ).toEqual([]);
  });
});

describe('the extension clicks a button only through press()', { timeout: 30_000 }, () => {
  it.each(['button.click();', 'find()?.click();', "fire(button, 'click');"])('%s', async (code) => {
    const errors = await errorsFor('apps/extension/src/sites/x.ts', `${code}\n`);
    expect(errors).toEqual([expect.stringContaining('press()')]);
  });
});
