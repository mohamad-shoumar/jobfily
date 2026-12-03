import type { Account, Accounts } from './ports/accounts.js';

export class GetAccount {
  constructor(private readonly accounts: Accounts) {}

  async execute(userId: string): Promise<Account | null> {
    return this.accounts.find(userId);
  }
}

/** Deletes the account and every row that is the user's (data rule 1). */
export class DeleteAccount {
  constructor(private readonly accounts: Accounts) {}

  async execute(userId: string): Promise<'deleted' | 'not_found'> {
    return (await this.accounts.delete(userId)) ? 'deleted' : 'not_found';
  }
}
