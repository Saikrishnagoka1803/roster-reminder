import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { REGISTRATION_RESPONSE } from '../src/auth/auth.service';
import { configureApp } from '../src/common/http/configure-app';
import {
  USERS_REPOSITORY,
  UsersRepository,
} from '../src/users/users.repository';

describe('Registration (e2e)', () => {
  let app: INestApplication<App>;
  let users: jest.Mocked<UsersRepository>;
  let createUnverified: jest.MockedFunction<
    UsersRepository['createUnverified']
  >;

  beforeEach(async () => {
    createUnverified = jest.fn().mockResolvedValue('created');
    users = {
      createUnverified,
      findForAuthentication: jest.fn().mockResolvedValue(null),
      findPublicById: jest.fn().mockResolvedValue(null),
      verifyEmailToken: jest.fn().mockResolvedValue(false),
      replaceEmailVerificationToken: jest.fn().mockResolvedValue(null),
      createPasswordResetToken: jest.fn().mockResolvedValue(null),
      resetPassword: jest.fn().mockResolvedValue(null),
    };
    const module: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(USERS_REPOSITORY)
      .useValue(users)
      .compile();

    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('normalises valid input and accepts registration', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: ' Employee@Example.com ',
        password: 'a sufficiently long password',
        displayName: ' Test Employee ',
        defaultTimezone: ' Europe/Dublin ',
      })
      .expect(202);

    expect(response.body).toEqual(REGISTRATION_RESPONSE);
    expect(createUnverified).toHaveBeenCalledTimes(1);
    const persistenceInput = createUnverified.mock.calls[0][0];
    expect(persistenceInput.email).toBe('employee@example.com');
    expect(persistenceInput.passwordHash).toMatch(/^\$argon2id\$/);
    expect(persistenceInput.displayName).toBe('Test Employee');
    expect(persistenceInput.defaultTimezone).toBe('Europe/Dublin');
    expect(persistenceInput.verificationTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(persistenceInput.verificationExpiresAt).toBeInstanceOf(Date);
  });

  it('rejects an invalid password, timezone, and unknown input', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'employee@example.com',
        password: 'too-short',
        displayName: 'Test Employee',
        defaultTimezone: 'Not/A_Timezone',
        role: 'admin',
      })
      .expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'The request contains invalid fields.',
    });
    expect(createUnverified).not.toHaveBeenCalled();
  });
});
