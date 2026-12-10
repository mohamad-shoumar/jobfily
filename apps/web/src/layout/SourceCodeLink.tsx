import type { ReactNode } from 'react';

/**
 * A link to the source code, or nothing when the deploy names no address (src/site.ts): a page
 * never links a placeholder.
 */
export function SourceCodeLink({
  url,
  newTab = false,
  children,
}: {
  url: string | null;
  newTab?: boolean;
  children: ReactNode;
}) {
  if (url === null) return null;
  return (
    <a href={url} rel="noreferrer noopener" {...(newTab ? { target: '_blank' } : {})}>
      {children}
    </a>
  );
}
