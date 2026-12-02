/**
 * Lowercase, with Latin accents removed: "München" -> "munchen", "Clēnera" -> "clenera". Only the
 * combining accents (U+0300-U+036F) go, so Japanese voicing marks stay: "ジ" is not "シ".
 */
export function plain(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase();
}

/** Lowercase words of letters and digits in any script; every other character separates words. */
export function words(text: string): string[] {
  return plain(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A word list kept in one string, "a b|c", so the list reads as data: ["a b", "c"]. */
export function phraseSet(list: string): Set<string> {
  return new Set(list.split('|'));
}
