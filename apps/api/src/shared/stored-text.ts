/**
 * Text Postgres cannot keep in a jsonb value: the NUL character, and half of a UTF-16 surrogate pair
 * (which is not a character at all). The shared contract lets both through, so they are refused here
 * with a 400 instead of failing the save.
 */
// eslint-disable-next-line no-control-regex
const UNSTORABLE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** The path of every string in `value` that Postgres cannot store, as "answers.home.city". */
export function unstorableText(value: unknown, path: string): string[] {
  if (typeof value === 'string') return UNSTORABLE.test(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((item, i) => unstorableText(item, `${path}.${i}`));
  if (value !== null && typeof value === 'object')
    return Object.entries(value).flatMap(([key, item]) => unstorableText(item, `${path}.${key}`));
  return [];
}
