const INVENTORY_USAGE =
  'usage: question-inventory [--no-fixtures] [--no-runs] [--sites N] [--dry-run]  ' +
  "(the repo's saved forms, every user's past fills, and the forms of N open Greenhouse and " +
  'Workable postings, 0 to 5000, default 0)';
const CATEGORIZE_USAGE =
  'usage: categorize-questions [--limit N] [--dry-run]  (at most N questions categorised)';

export interface InventoryArgs {
  fixtures: boolean;
  runs: boolean;
  /** How many job sites' forms to ask for. */
  sites: number;
  dryRun: boolean;
}

export interface CategorizeArgs {
  limit: number | null;
  dryRun: boolean;
}

/** `--name N` or `--name=N`, a whole number up to `max`; the usage line for anything else. */
function readNumber(argv: readonly string[], i: number, max: number, usage: string) {
  const [, inline] = argv[i]!.split('=', 2);
  const value = inline ?? argv[i + 1];
  if (value === undefined || !/^\d{1,7}$/.test(value) || Number(value) > max)
    throw new Error(usage);
  return { value: Number(value), next: inline === undefined ? i + 1 : i };
}

export function parseInventoryArgs(argv: readonly string[]): InventoryArgs {
  const args: InventoryArgs = { fixtures: true, runs: true, sites: 0, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--no-fixtures') args.fixtures = false;
    else if (arg === '--no-runs') args.runs = false;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg.split('=', 1)[0] === '--sites') {
      const { value, next } = readNumber(argv, i, 5000, INVENTORY_USAGE);
      args.sites = value;
      i = next;
    } else throw new Error(INVENTORY_USAGE);
  }
  return args;
}

export function parseCategorizeArgs(argv: readonly string[]): CategorizeArgs {
  const args: CategorizeArgs = { limit: null, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg.split('=', 1)[0] === '--limit') {
      const { value, next } = readNumber(argv, i, 1_000_000, CATEGORIZE_USAGE);
      args.limit = value;
      i = next;
    } else throw new Error(CATEGORIZE_USAGE);
  }
  return args;
}
