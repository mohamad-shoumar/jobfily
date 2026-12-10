import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { MAX_RESUME_BYTES, ProfileResponse, ResumeInfo } from '@jobfily/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';

// The profile and CV routes through the real NestJS app on real Postgres, with made-up users signed
// in by email link. The only stand-in is the mail provider (an outside service).
const APP = 'http://127.0.0.1:5173';
const EVIL = 'https://evil.example';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const PDF2 = Buffer.from('%PDF-1.4\n% a second CV\n%%EOF\n');

const EMPTY = {
  field: null,
  answers: {},
  resume: null,
  onboardedAt: null,
  updatedAt: null,
  notifyWhenFieldOpens: false,
};

describe('the profile and CV: /me/profile and /me/resume', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication;
  let mail: MemoryMail;
  let port: number;
  let ip = 1;
  let n = 0;

  beforeAll(async () => {
    t = await createTestDatabase();
    mail = new MemoryMail();
    app = await createApi(
      { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP, TRUST_PROXY_HOPS: '1' },
      { identity: { mailSender: mail } },
    );
    // Listening on a real port, so a test can send an upload as raw chunks.
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });
  beforeEach(() => {
    ip++;
  });

  const http = () => request(app.getHttpServer());

  /** Signs a new made-up user in by email link; the session cookie, as "name=value". */
  async function newUser(): Promise<string> {
    const email = `profile${++n}@example.com`;
    await http()
      .post('/auth/email/start')
      .set('Origin', APP)
      .set('X-Forwarded-For', `198.51.100.${ip}`)
      .send({ email })
      .expect(202);
    const token = new URL(mail.sent.at(-1)!.link).hash.replace(/^#token=/, '');
    const res = await http()
      .post('/auth/email/verify')
      .set('Origin', APP)
      .send({ token })
      .expect(200);
    return (res.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
  }

  /** Reads a response body as bytes, whatever its type. */
  const bytes = (res: Response, done: (err: Error | null, body: Buffer) => void) => {
    // In Node, superagent hands the parser the response stream itself.
    const stream = res as unknown as NodeJS.ReadableStream;
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.on('end', () => done(null, Buffer.concat(chunks)));
  };

  const as = (cookie: string, origin = APP) => ({
    get: () => http().get('/me/profile').set('Cookie', cookie),
    patch: (body: unknown) =>
      http()
        .patch('/me/profile')
        .set('Cookie', cookie)
        .set('Origin', origin)
        .send(body as object),
    upload: (content: Buffer, fileName?: string, type = 'application/pdf') => {
      const req = http()
        .put('/me/resume')
        .set('Cookie', cookie)
        .set('Origin', origin)
        .set('Content-Type', type);
      if (fileName !== undefined) req.set('X-File-Name', fileName);
      return req.send(content);
    },
    download: () => http().get('/me/resume').set('Cookie', cookie).buffer(true).parse(bytes),
    remove: () => http().delete('/me/resume').set('Cookie', cookie).set('Origin', origin),
  });

  const profileOf = async (cookie: string) =>
    ProfileResponse.parse((await as(cookie).get().expect(200)).body);

  /**
   * A PUT /me/resume over a raw connection: the headers as given, then `body` written in pieces
   * (none when null). The answer counts as soon as it arrives, even while the body is still being
   * sent; the connection is then dropped.
   */
  function rawUpload(
    headers: Record<string, string | number>,
    body: Buffer[] | null,
  ): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
    return new Promise((resolve, reject) => {
      let answered = false;
      const req = httpRequest({
        host: '127.0.0.1',
        port,
        method: 'PUT',
        path: '/me/resume',
        headers,
      });
      req.on('response', (res) => {
        answered = true;
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => {
          resolve({ status: res.statusCode!, headers: res.headers, body: text });
          req.destroy();
        });
      });
      req.on('error', (error) => {
        if (!answered) reject(error);
      });
      if (body === null) {
        req.flushHeaders();
        return;
      }
      for (const piece of body) {
        if (answered) break;
        req.write(piece);
      }
      req.end();
    });
  }

  it('every route needs a session (401)', async () => {
    await http().get('/me/profile').expect(401);
    await http().patch('/me/profile').set('Origin', APP).send({ field: 'finance' }).expect(401);
    await http()
      .put('/me/resume')
      .set('Origin', APP)
      .set('Content-Type', 'application/pdf')
      .send(PDF)
      .expect(401);
    await http().get('/me/resume').expect(401);
    await http().delete('/me/resume').set('Origin', APP).expect(401);
  });

  it('refuses every change from another site (403, CSRF), and nothing changes', async () => {
    const cookie = await newUser();
    await as(cookie).upload(PDF).expect(200);
    const evil = as(cookie, EVIL);
    expect((await evil.patch({ field: 'finance' }).expect(403)).body).toEqual({
      error: 'cross_site_request',
    });
    await evil.upload(PDF2).expect(403);
    await evil.remove().expect(403);
    await http().patch('/me/profile').set('Cookie', cookie).send({ field: 'finance' }).expect(403); // no Origin at all
    const profile = await profileOf(cookie);
    expect(profile.field).toBeNull();
    expect((await as(cookie).download().expect(200)).body).toEqual(PDF);
  });

  describe('GET and PATCH /me/profile', () => {
    it('a user who saved nothing gets the empty profile', async () => {
      expect(
        (
          await as(await newUser())
            .get()
            .expect(200)
        ).body,
      ).toEqual(EMPTY);
    });

    it('PATCH saves; each group given replaces the saved one whole, a group left out is kept', async () => {
      const cookie = await newUser();
      const me = as(cookie);
      const first = await me
        .patch({
          field: 'finance',
          answers: {
            home: {
              street: ' 12 Example Street, Apt 4 ',
              country: 'pt',
              city: ' Porto ',
              postalCode: '4000-001',
            },
            pay: { currency: 'eur', period: 'year', ask: 70000 },
            citizenships: ['pt', 'BR', 'PT'],
            notes: 'Open to hybrid.',
          },
        })
        .expect(200);
      expect(ProfileResponse.parse(first.body)).toMatchObject({
        field: 'finance',
        answers: {
          home: {
            street: '12 Example Street, Apt 4',
            country: 'PT',
            city: 'Porto',
            postalCode: '4000-001',
          },
          pay: { currency: 'EUR', period: 'year', ask: 70000 },
          citizenships: ['PT', 'BR'],
          notes: 'Open to hybrid.',
        },
        onboardedAt: null,
        resume: null,
      });

      const second = ProfileResponse.parse(
        (await me.patch({ answers: { home: { country: 'DE' }, citizenships: [] } }).expect(200))
          .body,
      );
      expect(second.field).toBe('finance');
      expect(second.answers).toEqual({
        home: { country: 'DE' },
        pay: { currency: 'EUR', period: 'year', ask: 70000 },
        citizenships: [],
        notes: 'Open to hybrid.',
      });
      expect((await profileOf(cookie)).answers).toEqual(second.answers);
    });

    it('field given as null clears it; left out keeps it; notes given empty is cleared', async () => {
      const cookie = await newUser();
      const me = as(cookie);
      await me.patch({ field: 'law', answers: { notes: 'Hi' } }).expect(200);
      await me.patch({ answers: { work: { relocate: true } } }).expect(200);
      expect((await profileOf(cookie)).field).toBe('law');
      const cleared = ProfileResponse.parse(
        (await me.patch({ field: null, answers: { notes: '' } }).expect(200)).body,
      );
      expect(cleared.field).toBeNull();
      expect(cleared.answers).toEqual({ work: { relocate: true } });
    });

    it('onboarded: true sets the date once; a later one never moves it, but updatedAt moves', async () => {
      const cookie = await newUser();
      const me = as(cookie);
      const first = ProfileResponse.parse(
        (await me.patch({ field: 'software', onboarded: true }).expect(200)).body,
      );
      expect(first.onboardedAt).not.toBeNull();
      expect(first.onboardedAt).toBe(first.updatedAt);
      await new Promise((r) => setTimeout(r, 5));
      const again = ProfileResponse.parse((await me.patch({ onboarded: true }).expect(200)).body);
      expect(again.onboardedAt).toBe(first.onboardedAt);
      expect(Date.parse(again.updatedAt!)).toBeGreaterThan(Date.parse(first.updatedAt!));
      expect((await profileOf(cookie)).onboardedAt).toBe(first.onboardedAt);
    });

    it('refuses a bad value with 400 naming the field, and saves nothing', async () => {
      const cookie = await newUser();
      const me = as(cookie);
      const bad = await me
        .patch({
          field: 'cooking',
          answers: {
            contact: { linkedin: 'javascript:alert(1)' },
            voluntary: { ethnicity: 'martian' },
          },
          onboarded: false,
        })
        .expect(400);
      expect(bad.body.problems).toEqual([
        expect.stringMatching(/^field: /),
        expect.stringMatching(/^answers\.contact\.linkedin: /),
        expect.stringMatching(/^answers\.voluntary\.ethnicity: /),
        expect.stringMatching(/^onboarded: /),
      ]);
      await me
        .patch({ answers: { workCountries: [{ country: 'DE' }, { country: 'de' }] } })
        .expect(400);
      await me.patch({ answers: { pay: { ask: 1.5 } } }).expect(400);
      await me.patch([]).expect(400);
      // Text Postgres cannot keep in jsonb is a 400 naming it, not a failed save.
      expect(
        (await me.patch({ answers: { notes: 'a\u0000b', home: { city: '\ud800' } } }).expect(400))
          .body.problems,
      ).toEqual([
        'answers.home.city: a character that cannot be saved',
        'answers.notes: a character that cannot be saved',
      ]);
      expect((await me.get().expect(200)).body).toEqual(EMPTY);
    });

    it('drops keys it does not know, a user id included', async () => {
      const cookie = await newUser();
      const other = await newUser();
      const res = await as(cookie)
        .patch({
          userId: 'someone-else',
          field: 'finance',
          answers: { home: { street: '12 Example Street', doorColour: 'blue' } },
        })
        .expect(200);
      const saved = ProfileResponse.parse(res.body);
      expect(saved.field).toBe('finance');
      // The street is kept; the key it does not know is dropped.
      expect(saved.answers).toEqual({ home: { street: '12 Example Street' } });
      expect((await as(other).get().expect(200)).body).toEqual(EMPTY);
    });

    it('voluntary answers take "prefer not to say", and a blank one stays blank', async () => {
      const cookie = await newUser();
      const res = await as(cookie)
        .patch({ answers: { voluntary: { gender: 'prefer_not', veteran: 'no', pronouns: '' } } })
        .expect(200);
      expect(ProfileResponse.parse(res.body).answers.voluntary).toEqual({
        gender: 'prefer_not',
        veteran: 'no',
        pronouns: null,
      });
    });
  });

  describe('asking to be emailed when your field opens (notifyWhenFieldOpens)', () => {
    /** The user's profile row, read from the database: none when nothing was saved. */
    const rowOf = async (cookie: string) => {
      const { email } = (await http().get('/me').set('Cookie', cookie).expect(200)).body as {
        email: string;
      };
      return t.db
        .selectFrom('profiles')
        .innerJoin('users', 'users.id', 'profiles.user_id')
        .select('profiles.field_notify_at')
        .where('users.email', '=', email)
        .executeTakeFirst();
    };
    const askedAt = async (cookie: string) => (await rowOf(cookie))?.field_notify_at;

    it('true keeps the request for a field with no jobs yet; asking again keeps the first time', async () => {
      const cookie = await newUser();
      const me = as(cookie);
      await me.patch({ field: 'finance' }).expect(200);
      const asked = ProfileResponse.parse(
        (await me.patch({ notifyWhenFieldOpens: true }).expect(200)).body,
      );
      expect(asked).toMatchObject({ field: 'finance', notifyWhenFieldOpens: true });
      const first = await askedAt(cookie);
      expect(first).toBeInstanceOf(Date);
      await new Promise((r) => setTimeout(r, 5));
      await me.patch({ notifyWhenFieldOpens: true }).expect(200);
      expect(await askedAt(cookie)).toEqual(first);
      expect((await profileOf(cookie)).notifyWhenFieldOpens).toBe(true);
    });

    it('saving the same field again keeps it; false clears it', async () => {
      const cookie = await newUser();
      const me = as(cookie);
      await me.patch({ field: 'law', notifyWhenFieldOpens: true }).expect(200);
      await me.patch({ field: 'law', answers: { notes: 'Hi' } }).expect(200);
      expect((await profileOf(cookie)).notifyWhenFieldOpens).toBe(true);
      const stopped = ProfileResponse.parse(
        (await me.patch({ notifyWhenFieldOpens: false }).expect(200)).body,
      );
      expect(stopped).toMatchObject({ field: 'law', notifyWhenFieldOpens: false });
      expect(await askedAt(cookie)).toBeNull();
    });

    it('changing the field clears it, unless the same patch asks again', async () => {
      const cookie = await newUser();
      const me = as(cookie);
      await me.patch({ field: 'finance', notifyWhenFieldOpens: true }).expect(200);
      const moved = ProfileResponse.parse((await me.patch({ field: 'software' }).expect(200)).body);
      expect(moved.notifyWhenFieldOpens).toBe(false);
      const again = ProfileResponse.parse(
        (await me.patch({ field: 'healthcare', notifyWhenFieldOpens: true }).expect(200)).body,
      );
      expect(again).toMatchObject({ field: 'healthcare', notifyWhenFieldOpens: true });
    });

    it('refuses true while the field is software or none (400 naming it), and saves nothing', async () => {
      const fresh = await newUser();
      const refused = await as(fresh).patch({ notifyWhenFieldOpens: true }).expect(400);
      expect(refused.body.problems).toEqual([expect.stringMatching(/^notifyWhenFieldOpens: /)]);
      // Not even the empty row the save would have made.
      expect(await rowOf(fresh)).toBeUndefined();

      const cookie = await newUser();
      const me = as(cookie);
      await me.patch({ field: 'software', answers: { notes: 'Hi' } }).expect(200);
      await me.patch({ answers: { notes: 'Changed' }, notifyWhenFieldOpens: true }).expect(400);
      await me.patch({ field: 'software', notifyWhenFieldOpens: true }).expect(400);
      expect(await profileOf(cookie)).toMatchObject({
        field: 'software',
        answers: { notes: 'Hi' },
        notifyWhenFieldOpens: false,
      });
      expect((await me.patch({ notifyWhenFieldOpens: 'yes' }).expect(400)).body.problems).toEqual([
        expect.stringMatching(/^notifyWhenFieldOpens: /),
      ]);
    });

    it("one user's request never shows in another's profile", async () => {
      const cookie = await newUser();
      const other = await newUser();
      await as(cookie).patch({ field: 'arts_media', notifyWhenFieldOpens: true }).expect(200);
      expect((await as(other).get().expect(200)).body).toEqual(EMPTY);
    });
  });

  describe('PUT, GET and DELETE /me/resume', () => {
    it('uploads a PDF, answers its details, and the profile shows them', async () => {
      const cookie = await newUser();
      const res = await as(cookie).upload(PDF, 'Sam%20Lee%20CV.pdf').expect(200);
      const info = ResumeInfo.parse(res.body);
      expect(info).toMatchObject({ fileName: 'Sam Lee CV.pdf', sizeBytes: PDF.length });
      expect((await profileOf(cookie)).resume).toEqual(info);
      const stored = await t.db
        .selectFrom('resumes')
        .select(['sha256', 'content'])
        .executeTakeFirstOrThrow();
      expect(stored.content).toEqual(PDF);
      expect(stored.sha256).toHaveLength(32);
    });

    it('downloads the bytes as uploaded, with its name, as an attachment that is never cached', async () => {
      const cookie = await newUser();
      const name = 'Currículo "São Paulo".pdf';
      await as(cookie).upload(PDF, encodeURIComponent(name)).expect(200);
      const res = await as(cookie).download().expect(200);
      expect(res.body).toEqual(PDF);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-length']).toBe(String(PDF.length));
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      // Quotes are dropped from the name when it is saved.
      expect(res.headers['content-disposition']).toBe(
        `attachment; filename="Curr_culo S_o Paulo.pdf"; filename*=UTF-8''Curr%C3%ADculo%20S%C3%A3o%20Paulo.pdf`,
      );
    });

    it('cleans the file name: base name only, .pdf added, cv.pdf when none is given', async () => {
      const cookie = await newUser();
      const name = async (header?: string) =>
        ResumeInfo.parse((await as(cookie).upload(PDF, header).expect(200)).body).fileName;
      expect(await name()).toBe('cv.pdf');
      expect(await name('..%2F..%2Fetc%2Fpasswd')).toBe('passwd.pdf');
      expect(await name('resume')).toBe('resume.pdf');
      expect(await name('%E0%A4%A')).toBe('%E0%A4%A.pdf');
      expect(await name('a'.repeat(300))).toHaveLength(200);
    });

    it('a new upload replaces the old one', async () => {
      const cookie = await newUser();
      await as(cookie).upload(PDF, 'first.pdf').expect(200);
      await as(cookie).upload(PDF2, 'second.pdf').expect(200);
      expect((await as(cookie).download().expect(200)).body).toEqual(PDF2);
      expect((await profileOf(cookie)).resume).toMatchObject({
        fileName: 'second.pdf',
        sizeBytes: PDF2.length,
      });
    });

    it('refuses what is not a PDF with 415, by its type or by its bytes, and keeps the old CV', async () => {
      const cookie = await newUser();
      await as(cookie).upload(PDF).expect(200);
      const notPdf = Buffer.from('PK\x03\x04 a .docx is a zip');
      expect((await as(cookie).upload(notPdf).expect(415)).body).toEqual({ error: 'pdf_only' });
      await as(cookie).upload(PDF, undefined, 'application/json').expect(415);
      await as(cookie).upload(PDF, undefined, 'application/octet-stream').expect(415);
      await as(cookie).upload(Buffer.alloc(0)).expect(415);
      await http()
        .put('/me/resume')
        .set('Cookie', cookie)
        .set('Origin', APP)
        .attach('file', PDF, 'cv.pdf')
        .expect(415);
      expect((await as(cookie).download().expect(200)).body).toEqual(PDF);
    });

    it('refuses a file over the limit with 413 by its Content-Length, before reading it', async () => {
      const cookie = await newUser();
      const res = await rawUpload(
        {
          Cookie: cookie,
          Origin: APP,
          'Content-Type': 'application/pdf',
          'Content-Length': MAX_RESUME_BYTES + 1,
        },
        null,
      );
      expect(res.status).toBe(413);
      expect(JSON.parse(res.body)).toEqual({ error: 'too_large' });
    });

    it('refuses a chunked upload with 413 as soon as it passes the limit', async () => {
      const cookie = await newUser();
      const piece = Buffer.alloc(256 * 1024, 0x20);
      const pieces = [Buffer.from('%PDF-1.7\n'), ...Array.from({ length: 24 }, () => piece)];
      const res = await rawUpload(
        { Cookie: cookie, Origin: APP, 'Content-Type': 'application/pdf' },
        pieces,
      );
      expect(res.status).toBe(413);
      expect(JSON.parse(res.body)).toEqual({ error: 'too_large' });
      await as(cookie).download().expect(404);
    });

    it('takes a file of exactly the limit', async () => {
      const cookie = await newUser();
      const big = Buffer.alloc(MAX_RESUME_BYTES, 0x20);
      PDF.copy(big);
      const res = await as(cookie).upload(big).expect(200);
      expect(ResumeInfo.parse(res.body).sizeBytes).toBe(MAX_RESUME_BYTES);
    });

    it('DELETE removes the CV (204), and 204 again when there is none', async () => {
      const cookie = await newUser();
      await as(cookie).upload(PDF).expect(200);
      await as(cookie).remove().expect(204);
      expect((await as(cookie).download().expect(404)).body.toString()).toBe(
        JSON.stringify({ error: 'not_found' }),
      );
      expect((await profileOf(cookie)).resume).toBeNull();
      await as(cookie).remove().expect(204);
    });
  });

  it("user B never sees or changes user A's profile or CV (data rule 7, eval 13)", async () => {
    const a = await newUser();
    const b = await newUser();
    await as(a)
      .patch({ field: 'finance', answers: { home: { city: 'Porto' } }, onboarded: true })
      .expect(200);
    await as(a).upload(PDF, 'a.pdf').expect(200);
    const aBefore = await profileOf(a);

    // B sees only their own, empty profile and no CV.
    expect((await as(b).get().expect(200)).body).toEqual(EMPTY);
    await as(b).download().expect(404);
    // B's changes touch only B's rows.
    await as(b)
      .patch({ field: 'law', answers: { home: { city: 'Faro' } } })
      .expect(200);
    await as(b).upload(PDF2, 'b.pdf').expect(200);
    await as(b).remove().expect(204);
    await as(b).remove().expect(204);

    expect(await profileOf(a)).toEqual(aBefore);
    expect((await as(a).download().expect(200)).body).toEqual(PDF);
    expect((await profileOf(b)).answers).toEqual({ home: { city: 'Faro' } });
  });

  it('deleting the account deletes the profile and the CV (data rule 1)', async () => {
    const cookie = await newUser();
    const other = await newUser();
    for (const c of [cookie, other]) {
      await as(c)
        .patch({ field: 'finance', answers: { notes: 'Hi' } })
        .expect(200);
      await as(c).upload(PDF).expect(200);
    }
    const count = async (table: 'profiles' | 'resumes') =>
      (await t.db.selectFrom(table).select('user_id').execute()).length;
    const before = { profiles: await count('profiles'), resumes: await count('resumes') };
    await http().delete('/me').set('Cookie', cookie).set('Origin', APP).expect(204);
    expect(await count('profiles')).toBe(before.profiles - 1);
    expect(await count('resumes')).toBe(before.resumes - 1);
    expect((await profileOf(other)).field).toBe('finance');
    expect((await as(other).download().expect(200)).body).toEqual(PDF);
  });
});
