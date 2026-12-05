import { describe, expect, it } from 'vitest';
import { parseBoardsArgs } from './boards.args.js';

describe('the boards command line', () => {
  it('import reads the file named', () => {
    expect(parseBoardsArgs(['import', '/data/boards.csv'])).toEqual({
      command: 'import',
      file: '/data/boards.csv',
    });
  });

  it('import - reads standard input, so a file can be piped into the production container', () => {
    expect(parseBoardsArgs(['import', '-'])).toEqual({ command: 'import', file: '-' });
  });

  it.each([
    [[]],
    [['import']],
    [['import', '']],
    [['export', 'a.csv']],
    [['import', 'a.csv', 'b.csv']],
  ])('refuses %j with the usage line', (args) => {
    expect(() => parseBoardsArgs(args)).toThrow('usage: boards import <file.csv | ->');
  });
});
