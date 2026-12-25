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

/** Which of the texts is the one wanted: the very same, else the only one with the same words. */
export function whichIs(texts: string[], wanted: string): number | null {
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  const exact = texts.findIndex((text) => tidy(text) === tidy(wanted));
  if (exact >= 0) return exact;
  const alike = texts.flatMap((text, at) => (sameText(text, wanted) ? [at] : []));
  return alike.length === 1 ? alike[0]! : null;
}
