import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig } from '../../../config/config.js';
import { createDatabase } from '../../../database/database.js';
import { ImportBoards } from '../application/import-boards.js';
import { KyselyBoardImport } from '../infrastructure/kysely-board-import.js';
import { parseBoardsArgs } from './boards.args.js';

/**
 * boards import <file.csv | ->: loads a list of real boards (`ats,slug,company`, or with a fourth
 * column `region`: empty, or `eu` for a Lever board hosted in the EU) as active boards, which the next
 * daily fetch reads. `-` reads standard input. In development: `pnpm boards-import
 * <file>`; in production, from the app image: `docker compose run --rm -T migrate boards import - <
 * boards.csv` (deploy/entrypoint.sh, docs/deploy.md).
 *
 * Every bad line is printed with its line number and reason, and the rest load. Safe to run again: a
 * board already stored is never added twice, changed, deactivated or deleted.
 * Exit status: 0 all loaded (or already there), 1 some lines refused (the rest loaded), 2 nothing read
 * (a wrong command line, an unreadable file, or a first line that is not the header).
 */
async function readInput(file: string): Promise<string> {
  if (file !== '-') {
    // pnpm runs the script in apps/api; a relative path means the folder the command was typed in.
    return readFile(resolve(process.env.INIT_CWD ?? process.cwd(), file), 'utf8');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

let args: ReturnType<typeof parseBoardsArgs>;
let text: string;
try {
  args = parseBoardsArgs(process.argv.slice(2));
  text = await readInput(args.file);
} catch (error) {
  const { code } = error as NodeJS.ErrnoException;
  console.error(code ? `boards import: cannot read the file (${code})` : (error as Error).message);
  process.exit(2);
}

const config = loadConfig(process.env);
const db = createDatabase(config.databaseUrl, { max: 1 });
try {
  const result = await new ImportBoards(new KyselyBoardImport(db)).execute(text);
  if (!result.ok) {
    console.error(`boards import: nothing loaded: ${result.reason}`);
    process.exitCode = 2;
  } else {
    for (const row of result.rejected) console.error(`line ${row.line}: ${row.reason}`);
    console.log(
      `boards import: ${result.read} boards read, ${result.added} added, ` +
        `${result.existing} already there, ${result.rejected.length} lines refused`,
    );
    process.exitCode = result.rejected.length > 0 ? 1 : 0;
  }
} finally {
  await db.destroy();
}
