const NBSP = String.fromCharCode(160);

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: NBSP,
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  eacute: 'é',
  egrave: 'è',
  aacute: 'á',
  agrave: 'à',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  uuml: 'ü',
  ouml: 'ö',
  auml: 'ä',
  szlig: 'ß',
  ccedil: 'ç',
  euro: '€',
  pound: '£',
};

/** Decodes HTML entities only; tags are left as text. For titles, where "<insert-job-you-excel-at/>" is real. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X'
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}

/**
 * The most description HTML read; the rest is cut. Board text is third-party, so no input is read
 * without a bound. The longest real one in the 2026-11-28 fetch (534,000 HTML fields of Greenhouse,
 * Ashby, Lever and Workable postings) is 493,011 characters; this is four times that.
 */
export const MAX_HTML_CHARS = 2_000_000;

/** The first `max` UTF-16 units of `text`, never ending on half of a character. */
export function capped(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/**
 * `text.replace(pattern, by)` for a pattern whose every match ends with `end`. Nothing past the
 * last `end` can match, so the regex never sees it: a tag pattern such as `<[^>]+>` would otherwise
 * scan to the end of the text from every "<" with no ">" after it, which is quadratic. Before the
 * last `end`, every scan finds one and either matches (consuming what it scanned) or fails at once,
 * so the replace is linear and its result is the same.
 */
export function replaceBeforeLast(text: string, end: string, pattern: RegExp, by: string): string {
  const cut = text.lastIndexOf(end) + end.length;
  if (cut < end.length) return text;
  return text.slice(0, cut).replace(pattern, by) + text.slice(cut);
}

const BLOCK =
  /<\/?(p|div|br|h[1-6]|ul|ol|tr|table|section|article|header|footer|blockquote|pre)\b[^>]*>/gi;

/**
 * Drops every `<script>...</script>` and `<style>...</style>`, each for one space: the same result
 * as `replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')`, in linear time. That regex scans to
 * the end of the text for every opening tag that never closes; here, once a closing tag is not
 * found, no later opening tag of that name is tried, since none can close either.
 */
function dropScripts(html: string): string {
  const text = html.slice(0, html.lastIndexOf('>') + 1);
  const open = new Set(['script', 'style']);
  let kept = '';
  let from = 0;
  let at = 0;
  let opening = /<(script|style)\b[^>]*>/gi;
  while (open.size > 0) {
    opening.lastIndex = at;
    const tag = opening.exec(text);
    if (tag === null) break;
    const name = (tag[1] ?? '').toLowerCase();
    const closing = name === 'script' ? /<\/script>/gi : /<\/style>/gi;
    closing.lastIndex = tag.index + tag[0].length;
    const close = closing.exec(text);
    if (close === null) {
      open.delete(name);
      opening = new RegExp(`<(${[...open].join('|')})\\b[^>]*>`, 'gi');
      at = tag.index + 1;
      continue;
    }
    kept += `${html.slice(from, tag.index)} `;
    from = at = close.index + close[0].length;
  }
  return kept + html.slice(from);
}

/**
 * Job board HTML to plain text. Paragraphs and list items become lines, so a requirement stays
 * one quotable line for the tagger's evidence. Greenhouse escapes its HTML once more, so tags are
 * decoded before they are stripped. Reads at most MAX_HTML_CHARS characters.
 */
export function htmlToText(html: string): string {
  let s = capped(html, MAX_HTML_CHARS);
  if (/&lt;\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = dropScripts(s);
  s = replaceBeforeLast(s, '>', /<li\b[^>]*>/gi, '\n- ');
  s = replaceBeforeLast(s, '>', BLOCK, '\n');
  s = replaceBeforeLast(s, '>', /<[^>]+>/g, ' ');
  s = decodeEntities(s).replaceAll(NBSP, ' ');
  const lines = s
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v\r]+/g, ' ').trim())
    .filter((line) => line !== '');
  // "<li><p>text</p></li>" leaves the dash alone on its line: join it to the text that follows.
  const joined: string[] = [];
  for (const line of lines) {
    const last = joined.length - 1;
    if (joined[last] === '-' && !line.startsWith('-')) joined[last] = `- ${line}`;
    else joined.push(line);
  }
  return joined.filter((line) => line !== '-').join('\n');
}
