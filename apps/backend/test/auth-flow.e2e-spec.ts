import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import type { SessionResponse } from '../src/auth/auth.service';
import { configureApp } from '../src/common/http/configure-app';
import { PrismaService } from '../src/database/prisma.service';
import { EMAIL_SENDER } from '../src/email/email-sender';
import type { AccountEmail, EmailSender } from '../src/email/email-sender';

interface CapturedTokenEmail {
  account: AccountEmail;
  token: string;
}

class CapturingEmailSender implements EmailSender {
  readonly verifications: CapturedTokenEmail[] = [];
  readonly passwordResets: CapturedTokenEmail[] = [];
  readonly passwordChanges: AccountEmail[] = [];

  sendVerification(account: AccountEmail, token: string): Promise<void> {
    this.verifications.push({ account, token });
    return Promise.resolve();
  }

  sendPasswordReset(account: AccountEmail, token: string): Promise<void> {
    this.passwordResets.push({ account, token });
    return Promise.resolve();
  }

  sendPasswordChanged(account: AccountEmail): Promise<void> {
    this.passwordChanges.push(account);
    return Promise.resolve();
  }
}

describe('F1 authentication flow (e2e)', () => {
  let app: INestApplication<App>;
  let database: PrismaService;
  let emails: CapturingEmailSender;
  let jwt: JwtService;

  beforeEach(async () => {
    emails = new CapturingEmailSender();
    const module: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EMAIL_SENDER)
      .useValue(emails)
      .compile();

    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    database = module.get(PrismaService);
    jwt = module.get(JwtService);
    await database.user.deleteMany();
  });

  afterEach(async () => {
    await database.user.deleteMany();
    await app.close();
  });

  it('registers, verifies, logs in, authenticates, rotates, and detects replay', async () => {
    await registerAndVerify();

    const login = await loginWith('initial password for employee');
    const me = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', `Bearer ${login.accessToken}`)
      .expect(200);
    expect(me.body).toMatchObject({
      email: 'employee@example.com',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
    });
    expect(me.body).not.toHaveProperty('passwordHash');

    const rotatedResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.refreshToken })
      .expect(200);
    const rotated = rotatedResponse.body as SessionResponse;
    expect(rotated.refreshToken).not.toBe(login.refreshToken);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.refreshToken })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotated.refreshToken })
      .expect(401);
    await expect(
      database.authSession.count({ where: { revokedAt: null } }),
    ).resolves.toBe(0);
  });

  it('revokes the current session and all user sessions', async () => {
    await registerAndVerify();
    const first = await loginWith('initial password for employee');

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('authorization', `Bearer ${first.accessToken}`)
      .send({ refreshToken: first.refreshToken })
      .expect(204);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken })
      .expect(401);

    const second = await loginWith('initial password for employee');
    const third = await loginWith('initial password for employee');
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout-all')
      .set('authorization', `Bearer ${second.accessToken}`)
      .expect(204);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: second.refreshToken })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: third.refreshToken })
      .expect(401);
  });

  it('resets the password once and revokes existing sessions', async () => {
    await registerAndVerify();
    const existingSession = await loginWith('initial password for employee');

    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'employee@example.com' })
      .expect(202);
    const resetToken = emails.passwordResets[0]?.token;
    expect(resetToken).toEqual(expect.any(String));

    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({
        token: resetToken,
        password: 'replacement password for employee',
      })
      .expect(200);
    expect(emails.passwordChanges).toHaveLength(1);
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, password: 'another replacement password' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: existingSession.refreshToken })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'employee@example.com',
        password: 'initial password for employee',
      })
      .expect(401);
    await loginWith('replacement password for employee');
  });

  it('keeps account lookup responses neutral and rate limits abuse', async () => {
    const unknownForgot = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'unknown@example.com' })
      .expect(202);
    expect(unknownForgot.body).toEqual({
      message:
        'If an eligible account exists, a password-reset link will be sent.',
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({})
        .expect(400);
    }
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({})
      .expect(429);
  });

  it('replaces verification tokens and rejects expired credentials', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'employee@example.com',
        password: 'initial password for employee',
        displayName: 'Test Employee',
        defaultTimezone: 'Europe/Dublin',
      })
      .expect(202);
    const originalToken = emails.verifications[0]?.token;

    await request(app.getHttpServer())
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'employee@example.com' })
      .expect(202);
    const replacementToken = emails.verifications[1]?.token;
    expect(replacementToken).not.toBe(originalToken);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: originalToken })
      .expect(400);

    await database.emailVerificationToken.updateMany({
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: replacementToken })
      .expect(400);
  });

  it('rejects missing, malformed, wrong-type, and expired access tokens', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', 'Bearer malformed-token')
      .expect(401);

    const options = {
      secret: 'test-only-jwt-secret-at-least-32-characters',
      issuer: 'roster-reminder-api',
      audience: 'roster-reminder-clients',
    };
    const wrongType = await jwt.signAsync(
      { sub: 'user-id', sessionId: 'session-id', type: 'refresh' },
      { ...options, expiresIn: 60 },
    );
    const expired = await jwt.signAsync(
      { sub: 'user-id', sessionId: 'session-id', type: 'access' },
      { ...options, expiresIn: -1 },
    );
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', `Bearer ${wrongType}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('authorization', `Bearer ${expired}`)
      .expect(401);
  });

  it('rejects locally known common passwords', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'employee@example.com',
        password: 'passwordpassword',
        displayName: 'Test Employee',
        defaultTimezone: 'Europe/Dublin',
      })
      .expect(400);
    await expect(database.user.count()).resolves.toBe(0);
  });

  const registerAndVerify = async (): Promise<void> => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'employee@example.com',
        password: 'initial password for employee',
        displayName: 'Test Employee',
        defaultTimezone: 'Europe/Dublin',
      })
      .expect(202);
    const verificationToken = emails.verifications[0]?.token;
    expect(verificationToken).toEqual(expect.any(String));

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'employee@example.com',
        password: 'initial password for employee',
      })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verificationToken })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verificationToken })
      .expect(400);
  };

  const loginWith = async (password: string): Promise<SessionResponse> => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'employee@example.com', password })
      .expect(200);
    return response.body as SessionResponse;
  };
});
