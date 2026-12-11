/** Comparing what two texts say: case, accents, spacing and punctuation do not matter. */

export const wordsOf = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();

export const sameText = (a: string, b: string): boolean =>
  wordsOf(a) === wordsOf(b) && (wordsOf(a) !== '' || a.trim() === b.trim());
