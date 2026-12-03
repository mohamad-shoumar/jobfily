import { Controller, Get, Module, UseGuards, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiModule } from '../../../api.module.js';
import { loadConfig } from '../../../config/config.js';
import { MemoryMail } from '../../../testing/identity-memory-ports.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { loadPlatformConfig } from '../../platform/interface/platform.config.js';
import type { CurrentUser } from '../application/sessions.js';
import { SessionGuard, SignedIn } from './guards.js';
import { loadIdentityConfig } from './identity.config.js';

const APP = 'http://127.0.0.1:5173';

/** A route of another context (as the shortlist or tracker will have), guarded by the session. */
@Controller('probe')
@UseGuards(SessionGuard)
class ProbeController {
  @Get()
  whoAmI(@SignedIn() user: CurrentUser): { userId: string } {
    return { userId: user.userId };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('SessionGuard in another module', () => {
  let t: TestDatabase;
  let app: INestApplication;
  const mail = new MemoryMail();

  beforeAll(async () => {
    t = await createTestDatabase();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ApiModule.forRoot(
          loadConfig({ DATABASE_URL: t.url, NODE_ENV: 'test' }),
          loadPlatformConfig({}),
          loadIdentityConfig({ NODE_ENV: 'test', PUBLIC_BASE_URL: APP }),
          { mailSender: mail },
        ),
        ProbeModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });

  it('guards a route of another context with no import of the identity module, and gives it the user id', async () => {
    const http = () => request(app.getHttpServer());
    await http().get('/probe').expect(401);
    await http()
      .post('/auth/email/start')
      .set('Origin', APP)
      .send({ email: 'ada@example.com' })
      .expect(202);
    const token = new URL(mail.sent.at(-1)!.link).hash.replace('#token=', '');
    const res = await http()
      .post('/auth/email/verify')
      .set('Origin', APP)
      .send({ token })
      .expect(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    const { id } = await t.db
      .selectFrom('users')
      .select('id')
      .where('email', '=', 'ada@example.com')
      .executeTakeFirstOrThrow();
    expect((await http().get('/probe').set('Cookie', cookie).expect(200)).body).toEqual({
      userId: id,
    });
  });
});
