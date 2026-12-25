const USAGE =
  'usage: ai-backfill [--days N] [--limit N] [--dry-run]  ' +
  '(postings first seen in the last N days, 1 to 365, default 30; at most N postings read)';

export interface BackfillArgs {
  days: number;
  /** At most this many postings read; null for all. */
  limit: number | null;
  dryRun: boolean;
}

/** The backfill's command line. Anything it does not know is refused, with the usage line. */
export function parseBackfillArgs(argv: readonly string[]): BackfillArgs {
  const args: BackfillArgs = { days: 30, limit: null, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--dry-run') {
      args.dryRun = true;
      continue;
    }
    const [name, inline] = arg.split('=', 2);
    if (name !== '--days' && name !== '--limit') throw new Error(USAGE);
    const value = inline ?? argv[++i];
    if (value === undefined || !/^[1-9]\d{0,6}$/.test(value)) throw new Error(USAGE);
    if (name === '--limit') args.limit = Number(value);
    else if (Number(value) <= 365) args.days = Number(value);
    else throw new Error(USAGE);
  }
  return args;
}
