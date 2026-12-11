import { describe, expect, it } from 'vitest';
import { JobfilyApi, NotConnected } from './api';

// Jobfily's real answers are in e2e/tests/extension/. Here it refuses the tokens a test names.
describe('asking Jobfily with a token it refuses', () => {
  /** An api whose connection gives `tokens` one after another, null once it has ended. */
  const apiWith = (tokens: string[], refused: string[]) => {
    const sent: string[] = [];
    const server = async (_url: unknown, init?: RequestInit) => {
      const token = new Headers(init!.headers).get('authorization')!.replace('Bearer ', '');
      sent.push(token);
      return refused.includes(token)
        ? Response.json({ error: 'not_connected' }, { status: 401 })
        : Response.json({ email: 'sam@example.com' });
    };
    const api = new JobfilyApi(
      'https://jobfily.example',
      async (bad) => tokens[bad === undefined ? 0 : tokens.indexOf(bad) + 1] ?? null,
      server as typeof fetch,
    );
    return { api, sent };
  };

  it('asks once more with a new one', async () => {
    const { api, sent } = apiWith(['jfa_1', 'jfa_2'], ['jfa_1']);
    expect(await api.account()).toBe('sam@example.com');
    expect(sent).toEqual(['jfa_1', 'jfa_2']);
  });

  it('is connected to no one when the connection has ended, or the new one is refused too', async () => {
    expect(await apiWith(['jfa_1'], ['jfa_1']).api.account()).toBeNull();
    const { api, sent } = apiWith(['jfa_1', 'jfa_2', 'jfa_3'], ['jfa_1', 'jfa_2']);
    await expect(api.plan('1')).rejects.toThrow(NotConnected);
    expect(sent).toHaveLength(2);
  });
});
