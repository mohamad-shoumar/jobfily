import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApi } from '../bootstrap.js';
import { MemoryMail } from './identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from './test-database.js';

/** The web app's origin the api is told about: the only one a change may come from. */
export const APP = 'http://127.0.0.1:5173';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** The real api on a fresh database, with made-up users signed in by email link. */
export interface SignedInApi {
  app: INestApplication;
  t: TestDatabase;
  /** Signs a new user in; their session cookie, as "name=value", and their id. */
  newUser(): Promise<{ cookie: string; id: string }>;
  /** A request as that user, from the app's origin unless another is given. */
  as(cookie: string, origin?: string): (method: Method, path: string) => request.Test;
  /** A request with no session. */
  anyone(method: Method, path: string): request.Test;
  close(): Promise<void>;
}

/** The only stand-in is the mail provider, an outside service. `env` adds to the api's settings. */
export async function signedInApi(env: Record<string, string> = {}): Promise<SignedInApi> {
  const t = await createTestDatabase();
  const mail = new MemoryMail();
  const app = await createApi(
    { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP, TRUST_PROXY_HOPS: '1', ...env },
    { identity: { mailSender: mail } },
  );
  await app.init();
  const http = () => request(app.getHttpServer());
  let n = 0;

  return {
    app,
    t,
    async newUser() {
      const email = `user${++n}@example.com`;
      await http()
        .post('/auth/email/start')
        .set('Origin', APP)
        .set('X-Forwarded-For', `198.51.100.${n}`)
        .send({ email })
        .expect(202);
      const token = new URL(mail.sent.at(-1)!.link).hash.replace(/^#token=/, '');
      const res = await http()
        .post('/auth/email/verify')
        .set('Origin', APP)
        .send({ token })
        .expect(200);
      const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
      const { id } = await t.db
        .selectFrom('users')
        .select('id')
        .where('email', '=', email)
        .executeTakeFirstOrThrow();
      return { cookie, id };
    },
    as:
      (cookie, origin = APP) =>
      (method, path) =>
        http()[method](path).set('Cookie', cookie).set('Origin', origin),
    anyone: (method, path) => http()[method](path).set('Origin', APP),
    async close() {
      await app.close();
      await t.destroy();
    },
  };
}
