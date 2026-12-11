/** Finding an answer among a site's own options. */

export const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Whether an option is this answer: the same words; case, accents and spaces aside. */
export const matches = (option: string, answer: string | undefined) =>
  answer !== undefined && answer.trim() !== '' && plain(option) === plain(answer);

const names = new Intl.DisplayNames(['en'], { type: 'region' });

/** What to type into a place search, best first. */
export function searches(text: string, place: { city: string; country: string }): string[] {
  const { city, country } = place;
  const name = /^[A-Z]{2}$/.test(country) ? names.of(country)! : country;
  return [...new Set([text, city, name])];
}
