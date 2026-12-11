import type { ConnectionsResponse } from '@jobfily/shared';

export type Connection = ConnectionsResponse['connections'][number];

/** False for the Jobfily extension: only it can have the scope `autofill` (a name proves nothing). */
export const isAssistant = (c: Pick<Connection, 'scopes'>): boolean =>
  !c.scopes.includes('autofill');

export function connectionName(c: Pick<Connection, 'scopes' | 'clientName'>): string {
  if (!isAssistant(c)) return 'Jobfily extension (fills application forms)';
  return c.clientName ?? 'An app that gave no name';
}

/** What an expired connection says, and where to connect again. */
export const expiredLine = (c: Pick<Connection, 'scopes'>): string =>
  isAssistant(c)
    ? 'Expired: add Jobfily in the assistant again to use it.'
    : 'Expired: connect the extension again to use it.';
