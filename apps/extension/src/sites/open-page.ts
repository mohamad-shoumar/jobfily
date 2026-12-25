import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Field, Site } from '../form/types';

/** For tests: shows a saved page (__fixtures__/<site>/<name>.html) as the document. Its scripts do not run. */
export function openPage(site: string, name: string): void {
  const html = readFileSync(
    join(import.meta.dirname, '__fixtures__', site, `${name}.html`),
    'utf8',
  );
  const page = new DOMParser().parseFromString(html, 'text/html');
  document.replaceChild(document.adoptNode(page.documentElement), document.documentElement);
}

/** The one question that starts with `words`. */
export function ask(site: Site, words: string): Field {
  const found = site.fields().filter((field) => field.question.startsWith(words));
  if (found.length !== 1) throw new Error(`${found.length} questions start with "${words}"`);
  return found[0]!;
}
