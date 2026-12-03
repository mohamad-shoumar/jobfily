import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { systemClock } from '../shared/clock.js';
import { registry } from './registry.js';
import { runEval } from './runner.js';

/** Entry point for `pnpm eval tagger|dedup [--hidden|--check] [--json <file>]` (see runner.ts). */
const root = fileURLToPath(new URL('../../../../', import.meta.url));

/** The commit a hidden or check run scored, marked -dirty when other files had uncommitted changes. */
function gitCommit(): string {
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  try {
    const dirty = git('status', '--porcelain', '--', '.', ':!evals/hidden-runs.log') !== '';
    return `${git('rev-parse', '--short=12', 'HEAD')}${dirty ? '-dirty' : ''}`;
  } catch {
    return 'unknown';
  }
}

process.exitCode = await runEval(process.argv.slice(2), {
  registry,
  root,
  cwd: process.env.INIT_CWD ?? process.cwd(),
  env: process.env,
  clock: systemClock,
  gitCommit,
  write: (text) => process.stdout.write(text),
});
