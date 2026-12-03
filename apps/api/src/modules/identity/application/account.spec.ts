import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryIdentity } from '../../../testing/identity-memory-ports.js';
import { DeleteAccount, GetAccount } from './account.js';

const NOW = new Date('2026-12-03T10:00:00Z');

describe('account', () => {
  let store: MemoryIdentity;
  let ada: string;

  beforeEach(async () => {
    store = new MemoryIdentity(() => NOW);
    ada = (await store.userFor('email', 'ada@example.com', 'ada@example.com')).userId;
  });

  it("GetAccount gives the user's own email", async () => {
    expect(await new GetAccount(store).execute(ada)).toEqual({
      id: ada,
      email: 'ada@example.com',
      createdAt: NOW,
    });
  });

  it('GetAccount is null for a user that is gone', async () => {
    expect(await new GetAccount(store).execute('user-404')).toBeNull();
  });

  it('DeleteAccount deletes the user and says so; a second delete finds no one', async () => {
    expect(await new DeleteAccount(store).execute(ada)).toBe('deleted');
    expect(store.users).toEqual([]);
    expect(await new DeleteAccount(store).execute(ada)).toBe('not_found');
  });
});
