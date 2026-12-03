const USAGE = 'usage: ai-backfill [--days N] [--dry-run]  (N from 1 to 365, default 30)';

export interface BackfillArgs {
  days: number;
  dryRun: boolean;
}

/** The backfill's command line. Anything it does not know is refused, with the usage line. */
export function parseBackfillArgs(argv: readonly string[]): BackfillArgs {
  const args: BackfillArgs = { days: 30, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--dry-run') {
      args.dryRun = true;
      continue;
    }
    let value: string | undefined;
    if (arg === '--days') value = argv[++i];
    else if (arg.startsWith('--days=')) value = arg.slice('--days='.length);
    else throw new Error(USAGE);
    if (value === undefined || !/^\d+$/.test(value)) throw new Error(USAGE);
    const days = Number(value);
    if (days < 1 || days > 365) throw new Error(USAGE);
    args.days = days;
  }
  return args;
}
