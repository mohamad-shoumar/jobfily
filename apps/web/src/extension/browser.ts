/**
 * Whether the extension can be loaded in this browser: one built on Chrome (Chrome, Edge, Brave, Arc),
 * on a computer. The browser's own text about itself is all a page can go by; a wrong guess only
 * changes what the install dialog says.
 */
export type InstallIn = 'yes' | 'phone' | 'other_browser';

export function installIn({
  userAgent,
  maxTouchPoints,
}: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): InstallIn {
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/Android|iPhone|iPad|Mobile/.test(userAgent)) return 'phone';
  if (userAgent.includes('Macintosh') && maxTouchPoints > 1) return 'phone';
  return userAgent.includes('Chrome/') ? 'yes' : 'other_browser';
}

/** The command that builds the extension for this Jobfily: PowerShell sets a variable its own way. */
export function buildCommand(origin: string, userAgent: string): string {
  const build = 'pnpm --filter @jobfily/extension build';
  return userAgent.includes('Windows')
    ? `$env:JOBFILY_ORIGIN='${origin}'; ${build}`
    : `JOBFILY_ORIGIN=${origin} ${build}`;
}
