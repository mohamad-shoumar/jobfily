import type { Answer, Field } from './types';

/** Whether what a field shows after filling is the answer that was meant. */
export function agrees(answer: Answer, field: Field, shown: string[]): boolean {
  if (answer.kind === 'checked') return answer.checked === shown.length > 0;
  if (shown.length === 0) return false;
  switch (answer.kind) {
    case 'options':
      return answer.options.every((option) => shown.some((text) => sameOption(option, text)));
    case 'text':
      if (answer.place) return true; // The list gives its own spelling.
      if (field.meaning === 'phone') return sameNumber(answer.text, shown.join(' '));
      return sameText(answer.text, shown.join(' '));
    case 'date':
    case 'resume':
      return true;
  }
}

/** Every country's calling code, with the 0 that some countries put behind it. */
const CODE =
  /^(?:1|7|2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|(?:2[1-689]|3[578]|42|5[09]|6[7-9]|8[05789]|9[679])\d)0?$/;

/** The same phone number, which a box may show in its own spacing and without the country's code. */
export function sameNumber(a: string, b: string): boolean {
  const [short, long] = [a, b]
    .map((text) => text.replace('(0)', '').replace(/\D/g, '').replace(/^0+/, ''))
    .sort((x, y) => x.length - y.length) as [string, string];
  if (short === '' || !long.endsWith(short)) return false;
  return short === long || CODE.test(long.slice(0, -short.length));
}

/** Two options may differ by one of these alone: "<5 years", ">5 years". */
const signs = (text: string) => text.replace(/[^<>≤≥$€£]/g, '');

/** One is in the other, in whole words: "+44" for "United Kingdom +44", never "No" for "None". */
function sameOption(a: string, b: string): boolean {
  if (signs(a) !== signs(b)) return false;
  const [x, y] = [` ${words(a)} `, ` ${words(b)} `];
  return x.trim() !== '' && y.trim() !== ''
    ? x.includes(y) || y.includes(x)
    : a.trim() === b.trim();
}

/** The same letters and digits: a site may space a number or drop "https://". */
function sameText(a: string, b: string): boolean {
  const [x, y] = [words(a).replaceAll(' ', ''), words(b).replaceAll(' ', '')];
  return x === y || (y !== '' && x.replace(/^https?/, '') === y.replace(/^https?/, ''));
}

const words = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()
    .toLowerCase();
