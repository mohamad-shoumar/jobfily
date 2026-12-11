import type { Answer, Field } from './types';

/** Whether what a field shows after filling is the answer that was meant. */
export function agrees(answer: Answer, field: Field, shown: string[]): boolean {
  if (answer.kind === 'checked') return answer.checked === shown.length > 0;
  if (shown.length === 0) return false;
  switch (answer.kind) {
    case 'options':
      return answer.options.every((option) => shown.some((text) => sameOption(option, text)));
    case 'text':
      // A place list gives its own spelling, and a phone box its own spacing or a separate code.
      if (answer.place || field.meaning === 'phone') return true;
      return sameText(answer.text, shown.join(' '));
    case 'date':
    case 'resume':
      return true;
  }
}

/** One is in the other, in whole words: "+44" for "United Kingdom +44", never "No" for "None". */
function sameOption(a: string, b: string): boolean {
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
