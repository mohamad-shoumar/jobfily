import { describe, expect, it } from 'vitest';
import { type Connection, connectionName, expiredLine, isAssistant } from './connections';

const connection = (over: Partial<Connection>): Connection => ({
  id: '1',
  clientId: 'jfm_x',
  clientKind: 'registered',
  clientName: 'Some Tool',
  scopes: ['shortlist:read'],
  connectedAt: '2026-12-11T09:00:00Z',
  expired: false,
  ...over,
});

describe('the connections on the account page', () => {
  it('the extension is known by what it may do, never by the name a client gave', () => {
    const extension = connection({ clientName: 'anything', scopes: ['autofill'] });
    expect(connectionName(extension)).toBe('Jobfily extension (fills application forms)');
    expect(isAssistant(extension)).toBe(false);
    const posing = connection({ clientName: 'Jobfily extension' });
    expect(connectionName(posing)).toBe('Jobfily extension');
    expect(isAssistant(posing)).toBe(true);
  });

  it('an assistant is called by its own name, or said to have none', () => {
    expect(connectionName(connection({}))).toBe('Some Tool');
    expect(connectionName(connection({ clientName: null }))).toBe('An app that gave no name');
  });

  it('an expired one says where to connect again: in the assistant, or the extension', () => {
    expect(expiredLine(connection({}))).toMatch(/add Jobfily in the assistant again/);
    expect(expiredLine(connection({ scopes: ['autofill'] }))).toMatch(/connect the extension/i);
  });
});
