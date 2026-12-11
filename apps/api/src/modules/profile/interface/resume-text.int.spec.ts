import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signedInApi, type SignedInApi } from '../../../testing/signed-in-api.js';
import { GetResumeText } from '../application/resume-text.js';

// The use case other contexts call, as the api wires it: the stored CV, read by its own process.
const CV = readFileSync(new URL('../infrastructure/__fixtures__/one-column.pdf', import.meta.url));

describe('the text of the stored CV', { timeout: 120_000 }, () => {
  let api: SignedInApi;
  beforeAll(async () => {
    api = await signedInApi();
  });
  afterAll(async () => {
    await api?.close();
  });

  it("reads the user's own CV, and none of another user's; no web route gives it out", async () => {
    const sam = await api.newUser();
    const alex = await api.newUser();
    const upload = (cookie: string, pdf: Buffer) =>
      api
        .as(cookie)('put', '/me/resume')
        .set('Content-Type', 'application/pdf')
        .send(pdf)
        .expect(200);
    await upload(sam.cookie, CV);
    const getText = api.app.get(GetResumeText);
    const read = await getText.execute(sam.id);
    expect(read).toMatchObject({ kind: 'text', pages: 1, truncated: false });
    expect((read as { text: string }).text).toContain('Software Engineer, Example Software Ltd');
    expect(await getText.execute(alex.id)).toBe('none');
    await upload(alex.cookie, CV.subarray(0, 2000));
    expect(await getText.execute(alex.id)).toBe('unreadable');
    await api.as(sam.cookie)('get', '/me/resume/text').expect(404);
  });
});
