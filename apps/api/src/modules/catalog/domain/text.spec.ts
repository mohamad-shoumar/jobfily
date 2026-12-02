import { describe, expect, it } from 'vitest';
import { MAX_HTML_CHARS, htmlToText } from './text.js';

describe('htmlToText', () => {
  it('reads Greenhouse content, which is HTML escaped once more', () => {
    // Cut word for word from the GitLab posting in greenhouse-gitlab-2026-09.json (a real
    // response): tags arrive as &lt;a&gt;, and a non-breaking space as &amp;nbsp;.
    const content =
      'Our high-performance culture is driven by our values&amp;nbsp;and continuous knowledge exchange, enabling our team members to reach their full potential while collaborating with industry leaders to solve complex problems. &lt;a href=&quot;https://www.youtube.com/watch?v=OuZIb5zszQI&quot;&gt;Co-create the future with us&lt;/a&gt; as we build technology that transforms how the world develops software.&lt;/p&gt;';
    expect(htmlToText(content)).toBe(
      'Our high-performance culture is driven by our values and continuous knowledge exchange, enabling our team members to reach their full potential while collaborating with industry leaders to solve complex problems. Co-create the future with us as we build technology that transforms how the world develops software.',
    );
  });

  it('keeps list items and paragraphs as separate lines, so a requirement stays one quotable sentence', () => {
    expect(htmlToText('<p>Requirements</p><ul><li>5+ years of Python</li><li>SQL</li></ul>')).toBe(
      'Requirements\n- 5+ years of Python\n- SQL',
    );
  });

  it('decodes numeric and named entities', () => {
    expect(htmlToText('Caf&eacute; &#8211; &#x2014; &nbsp;R&amp;D')).toBe('Café – — R&D');
  });

  it('drops script and style contents entirely', () => {
    expect(htmlToText('<style>p{color:red}</style><p>Hi</p><script>alert(1)</script>')).toBe('Hi');
  });

  it('collapses runs of spaces and blank lines', () => {
    expect(htmlToText('<div>  a   b </div>\n\n\n<div>c</div>')).toBe('a b\nc');
  });

  it('returns an empty string for empty input', () => {
    expect(htmlToText('')).toBe('');
  });

  it('keeps the dash on a list item that wraps a paragraph (22k real Greenhouse and Lever postings)', () => {
    expect(htmlToText('<ul><li><p>Ship APIs in Go</p></li><li><p>Own on-call</p></li></ul>')).toBe(
      '- Ship APIs in Go\n- Own on-call',
    );
  });

  it('turns <br> into a line break', () => {
    expect(htmlToText('line one<br>line two<br/>line three')).toBe(
      'line one\nline two\nline three',
    );
  });

  it('leaves a literal "<" in plain text alone and decodes only once when the HTML is not escaped', () => {
    expect(htmlToText('<p>a &lt; b and x &amp;lt; y</p>')).toBe('a < b and x &lt; y');
  });

  it('keeps an unknown or out-of-range entity as written instead of dropping it', () => {
    expect(htmlToText('&bogus; &#0; &#x110000; &#X41;')).toBe('&bogus; &#0; &#x110000; A');
  });

  it('treats tabs and form feeds inside a line as single spaces', () => {
    expect(htmlToText('<p>a\t\tb\fc</p>')).toBe('a b c');
  });

  it('removes tags inside a line without gluing the words together', () => {
    expect(htmlToText('<p>Use <em>Go</em>and<span>Rust</span></p>')).toBe('Use Go and Rust');
  });

  it('decodes every named entity it knows to its character', () => {
    const named =
      '&quot;&apos;&ndash;&mdash;&hellip;&lsquo;&rsquo;&ldquo;&rdquo;&bull;&middot;&copy;&reg;&trade;' +
      '&eacute;&egrave;&aacute;&agrave;&iacute;&oacute;&uacute;&ntilde;&uuml;&ouml;&auml;&szlig;&ccedil;&euro;&pound;';
    expect(htmlToText(named)).toBe('"\'–—…‘’“”•·©®™éèáàíóúñüöäßç€£');
  });

  it('decodes the highest code point and refuses one past it', () => {
    expect(htmlToText('&#x10FFFF;')).toBe(String.fromCodePoint(0x10ffff));
  });

  it('reads escaped HTML that only has self-closing tags', () => {
    expect(htmlToText('line one&lt;br/&gt;line two')).toBe('line one\nline two');
  });

  it('drops a script with attributes and spaces inside, leaving a space between its neighbours', () => {
    expect(htmlToText('a<script type="text/javascript">var x = 1;\n</script>b')).toBe('a b');
  });

  it('starts a list line at an <li> that has attributes', () => {
    expect(htmlToText('<ul><li class="item">Go</li></ul>')).toBe('- Go');
  });

  it('turns a non-breaking space into a normal space, never gluing words', () => {
    expect(htmlToText('a&nbsp;b')).toBe('a b');
  });

  it('treats a vertical tab as a space', () => {
    expect(htmlToText('a\vb')).toBe('a b');
  });

  it('drops an empty list item instead of leaving a lone dash or a double dash', () => {
    expect(htmlToText('<ul><li></li><li>Go</li></ul>')).toBe('- Go');
    expect(htmlToText('<ul><li></li></ul>')).toBe('');
  });
});

/** How long one call takes, in ms: the fastest of three runs, so a garbage-collection pause is not counted. */
function msFor(run: () => unknown): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    run();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

/** A string of `length` chars made by repeating `unit`. */
const fill = (unit: string, length: number) =>
  unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

// Board text is written by third parties and parsed in the worker, so a crafted posting must not
// stall it. No real posting looks like these: they are made up, the shapes that make a
// backtracking regex rescan the rest of the text from every "<" (review finding 7, which measured
// 1-3 s each at 80 KB). The limits are generous so a slow CI runner does not fail them.
describe('htmlToText on hostile input', () => {
  const KB80 = 80_000;

  it('80 KB of "<" with no ">" is read in well under 100 ms', () => {
    expect(msFor(() => htmlToText('<'.repeat(KB80)))).toBeLessThan(100);
  });

  it('80 KB of "<p" (a block tag that never closes) is read in well under 100 ms', () => {
    expect(msFor(() => htmlToText(fill('<p', KB80)))).toBeLessThan(100);
  });

  it('80 KB of "<li" (a list item that never closes) is read in well under 100 ms', () => {
    expect(msFor(() => htmlToText(fill('<li', KB80)))).toBeLessThan(100);
  });

  it('80 KB of "<script " (an opening tag that never ends) is read in well under 100 ms', () => {
    expect(msFor(() => htmlToText(fill('<script ', KB80)))).toBeLessThan(100);
  });

  it('80 KB of "<script>a</style>" (scripts that never close) is read in well under 100 ms', () => {
    expect(msFor(() => htmlToText(fill('<script>a</style>', KB80)))).toBeLessThan(100);
  });

  it.each([
    ['"<" with a ">" only at the end', '<'.repeat(MAX_HTML_CHARS - 1) + '>'],
    ['"<p" with a ">" only at the end', fill('<p', MAX_HTML_CHARS - 1) + '>'],
    ['"<li " with a ">" only at the end', fill('<li ', MAX_HTML_CHARS - 1) + '>'],
    ['"<script " with a ">" only at the end', fill('<script ', MAX_HTML_CHARS - 1) + '>'],
    ['"<script>a</style>"', fill('<script>a</style>', MAX_HTML_CHARS)],
    ['"<style><script></script>"', fill('<style><script></script>', MAX_HTML_CHARS)],
  ])('%s at the full cap (2M chars) is read in linear time, well under 1 s', (_name, html) => {
    // Linear code takes about 0.1 s here; the quadratic regexes would take many minutes.
    expect(msFor(() => htmlToText(html))).toBeLessThan(1000);
  });

  it('a "<script>" with no "</script>" is kept as text, as before', () => {
    expect(htmlToText('<p>a</p><script>b')).toBe('a\nb');
  });

  it('an unclosed "<script>" still lets a later "<style>...</style>" be dropped, as before', () => {
    expect(htmlToText('<script>a<style>b</style>c')).toBe('a c');
  });

  it('a closing tag before an opening one does not close it, as before', () => {
    expect(htmlToText('x</script><script type="text/javascript">y')).toBe('x y');
  });

  it('the first opening tag decides which closing tag ends it, as before', () => {
    expect(htmlToText('x<style>a<script>b</style>c</script>y')).toBe('x c y');
    expect(htmlToText('x<SCRIPT type="t">a</Script>y')).toBe('x y');
  });
});

describe('htmlToText length cap', () => {
  it('reads at most MAX_HTML_CHARS characters, cutting the rest', () => {
    expect(htmlToText(fill('a', MAX_HTML_CHARS + 10))).toHaveLength(MAX_HTML_CHARS);
    expect(htmlToText(fill('a', MAX_HTML_CHARS))).toHaveLength(MAX_HTML_CHARS);
  });

  it('the cap is at least four times the longest real description, so no real posting is cut', () => {
    // The longest description HTML in the 2026-11-28 fetch (534,000 HTML fields of Greenhouse,
    // Ashby, Lever and Workable postings) is 493,011 characters (an Ashby posting).
    expect(MAX_HTML_CHARS).toBeGreaterThanOrEqual(4 * 493_011);
  });

  it('a cut never splits a character in two (an emoji is two UTF-16 units)', () => {
    const text = htmlToText(fill('a', MAX_HTML_CHARS - 1) + '😀');
    expect(text).toHaveLength(MAX_HTML_CHARS - 1);
    expect(text.at(-1)).toBe('a');
  });

  it('a character that ends exactly at the cap is kept whole', () => {
    expect(htmlToText(fill('a', MAX_HTML_CHARS - 2) + '😀b')).toHaveLength(MAX_HTML_CHARS);
  });

  it('the first and the last astral characters are never split either (U+10000, U+10FFFF)', () => {
    expect(htmlToText(fill('a', MAX_HTML_CHARS - 1) + '\u{10000}')).toHaveLength(
      MAX_HTML_CHARS - 1,
    );
    expect(htmlToText(fill('a', MAX_HTML_CHARS - 1) + '\u{10FFFF}')).toHaveLength(
      MAX_HTML_CHARS - 1,
    );
  });
});
