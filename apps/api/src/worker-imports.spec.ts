import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = dirname(fileURLToPath(import.meta.url));

/**
 * Every source file and package the file loads at run time through its static imports, followed
 * through relative ones. `import type` and `export type` are erased by the compiler, so they load
 * nothing and are skipped.
 */
function importGraph(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    const code = readFileSync(file, 'utf8');
    for (const match of code.matchAll(
      /(?:^|\n)\s*(?:import|export)[^'"]*?from\s+'([^']+)'|(?:^|\n)\s*import\s+'([^']+)'/g,
    )) {
      if (/^\s*(?:import|export)\s+type\b/.test(match[0])) continue;
      const spec = match[1] ?? match[2]!;
      if (!spec.startsWith('.')) {
        packages.add(spec);
        continue;
      }
      const target = resolve(dirname(file), spec).replace(/\.js$/, '.ts');
      if (existsSync(target)) queue.push(target);
    }
  }
  return { files, packages };
}

describe('the worker process never loads the api (ADR 001)', () => {
  it('nothing the worker imports reaches the MCP module or its SDK', () => {
    const { files, packages } = importGraph(join(src, 'bootstrap-worker.ts'));
    const reached = [...files].map((f) => relative(src, f));
    expect(reached.length).toBeGreaterThan(10);
    expect(reached.filter((f) => f.startsWith('modules/mcp/'))).toEqual([]);
    expect([...packages].filter((p) => p.startsWith('@modelcontextprotocol/'))).toEqual([]);
  });

  it('nothing the worker imports is an HTTP controller, not even one it would never mount', () => {
    const { files } = importGraph(join(src, 'bootstrap-worker.ts'));
    const reached = [...files].map((f) => relative(src, f));
    expect(reached.filter((f) => f.endsWith('.controller.ts'))).toEqual([]);
  });

  it('the api does load the MCP module, so the check above looks at a real import path', () => {
    const { files } = importGraph(join(src, 'bootstrap.ts'));
    expect([...files].map((f) => relative(src, f))).toContain(
      'modules/mcp/interface/mcp.module.ts',
    );
  });
});
