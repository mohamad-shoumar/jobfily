import type { INestApplication } from '@nestjs/common';
import { PlaceSearchResponse } from '@jobfily/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

// GET /places through the real NestJS app on real Postgres, with the committed city file and a
// made-up user signed in by email link. The only stand-in is the mail provider (an outside service).
const APP = 'http://127.0.0.1:5173';

describe('city search: GET /places', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication;
  let mail: MemoryMail;
  let cookie: string;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    t = await createTestDatabase();
    mail = new MemoryMail();
    app = await createApi(
      { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP, TRUST_PROXY_HOPS: '1' },
      { identity: { mailSender: mail } },
    );
    await app.init();
    await http()
      .post('/auth/email/start')
      .set('Origin', APP)
      .set('X-Forwarded-For', '198.51.100.7')
      .send({ email: 'sam@jobfily.example' })
      .expect(202);
    const token = new URL(mail.sent.at(-1)!.link).hash.replace(/^#token=/, '');
    const res = await http()
      .post('/auth/email/verify')
      .set('Origin', APP)
      .send({ token })
      .expect(200);
    cookie = (res.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });

  const places = (query: Record<string, string>) =>
    http().get('/places').query(query).set('Cookie', cookie);

  it('needs a session (401)', async () => {
    expect((await http().get('/places').query({ q: 'Porto' }).expect(401)).body).toEqual({
      error: 'signed_out',
    });
  });

  it('finds cities by the start of their name, accents ignored, the exact name first', async () => {
    const res = await places({ q: 'sao paulo' }).expect(200);
    const body = PlaceSearchResponse.parse(res.body);
    expect(body.places[0]).toEqual({ city: 'São Paulo', region: 'São Paulo', country: 'BR' });

    const porto = PlaceSearchResponse.parse((await places({ q: 'porto' }).expect(200)).body);
    expect(porto.places[0]).toEqual({ city: 'Porto', region: 'Porto', country: 'PT' });
    expect(porto.places.length).toBeLessThanOrEqual(8);
  });

  it('keeps one country when asked, whatever its case', async () => {
    const res = await places({ q: 'york', country: 'us' }).expect(200);
    const body = PlaceSearchResponse.parse(res.body);
    expect(body.places.length).toBeGreaterThan(0);
    expect(body.places.every((p) => p.country === 'US')).toBe(true);
    expect(body.places[0]).toEqual({ city: 'York', region: 'Pennsylvania', country: 'US' });
  });

  it('answers an empty list for a text shorter than 2 letters', async () => {
    expect((await places({ q: 'p' }).expect(200)).body).toEqual({ places: [] });
  });

  it('refuses a text over 60 characters, or a bad country, with 400 naming it', async () => {
    const long = await places({ q: 'x'.repeat(61) }).expect(400);
    expect(long.body.problems).toEqual([expect.stringMatching(/^q: /)]);
    const country = await places({ q: 'Porto', country: 'Portugal' }).expect(400);
    expect(country.body.problems).toEqual([expect.stringMatching(/^country: /)]);
    await http().get('/places').set('Cookie', cookie).expect(400);
  });
});
