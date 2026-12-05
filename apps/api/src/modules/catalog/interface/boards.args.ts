export const BOARDS_USAGE = 'usage: boards import <file.csv | ->';

export interface BoardsArgs {
  command: 'import';
  /** The CSV file to read, or '-' for standard input. */
  file: string;
}

/** The boards command line. Anything it does not know is refused, with the usage line. */
export function parseBoardsArgs(argv: readonly string[]): BoardsArgs {
  const [command, file, ...rest] = argv;
  if (command !== 'import' || file === undefined || file === '' || rest.length > 0)
    throw new Error(BOARDS_USAGE);
  return { command, file };
}
