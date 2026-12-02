/**
 * A posting's link, checked before it leaves an adapter: the app shows it as a link, so it must be
 * an absolute http or https URL. A javascript: or data: link would run in the user's browser. The
 * link is returned as the board wrote it, not normalised, so a posting does not read as changed.
 * The error names the field, never the link, which may be a script.
 */
export function webLink(link: string, board: string, field: string): string {
  let protocol: string | undefined;
  try {
    protocol = new URL(link).protocol;
  } catch {
    protocol = undefined;
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error(`${board} posting has no http(s) ${field}`);
  }
  return link;
}
