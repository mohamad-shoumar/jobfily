const USAGE = 'usage: attach-backlog [--dry-run]';

export interface AttachBacklogArgs {
  dryRun: boolean;
}

/** The catch-up's command line. Anything it does not know is refused, with the usage line. */
export function parseAttachBacklogArgs(argv: readonly string[]): AttachBacklogArgs {
  const args: AttachBacklogArgs = { dryRun: false };
  for (const arg of argv) {
    if (arg === '--dry-run') args.dryRun = true;
    else throw new Error(USAGE);
  }
  return args;
}
