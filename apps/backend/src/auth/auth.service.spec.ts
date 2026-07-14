import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { EMAIL_SENDER } from '../email/email-sender';
import type { EmailSender } from '../email/email-sender';
import { USERS_REPOSITORY } from '../users/users.repository';
import type { UsersRepository } from '../users/users.repository';
import { AccessTokenService } from './access/access-token.service';
import {
  AuthService,
  FORGOT_PASSWORD_RESPONSE,
  REGISTRATION_RESPONSE,
} from './auth.service';
import { PASSWORD_HASHER } from './password/password-hasher';
import type { PasswordHasher } from './password/password-hasher';
import { PasswordPolicyService } from './password/password-policy.service';
import { AUTH_SESSION_REPOSITORY } from './sessions/auth-session.repository';
import type { AuthSessionRepository } from './sessions/auth-session.repository';
import { RefreshTokenService } from './tokens/refresh-token.service';
import { VerificationTokenFactory } from './tokens/verification-token-factory';

describe('AuthService', () => {
  let service: AuthService;
  let users: jest.Mocked<UsersRepository>;
  let sessions: jest.Mocked<AuthSessionRepository>;
  let passwordHasher: jest.Mocked<PasswordHasher>;
  let emailSender: jest.Mocked<EmailSender>;
  let accessTokens: { sign: jest.Mock };
  let hashPassword: jest.MockedFunction<PasswordHasher['hash']>;
  let verifyPassword: jest.MockedFunction<PasswordHasher['verify']>;
  let createSession: jest.MockedFunction<AuthSessionRepository['create']>;
  let sendVerification: jest.MockedFunction<EmailSender['sendVerification']>;
  let sendPasswordReset: jest.MockedFunction<EmailSender['sendPasswordReset']>;

  beforeEach(async () => {
    users = {
      createUnverified: jest.fn().mockResolvedValue('created'),
      findForAuthentication: jest.fn().mockResolvedValue(null),
      findPublicById: jest.fn().mockResolvedValue(null),
      verifyEmailToken: jest.fn().mockResolvedValue(false),
      replaceEmailVerificationToken: jest.fn().mockResolvedValue(null),
      createPasswordResetToken: jest.fn().mockResolvedValue(null),
      resetPassword: jest.fn().mockResolvedValue(null),
    };
    createSession = jest.fn().mockResolvedValue({
      id: 'session-id',
      userId: 'user-id',
      familyId: 'family-id',
      absoluteExpiresAt: new Date('2030-01-01T00:00:00Z'),
    });
    sessions = {
      create: createSession,
      rotate: jest.fn().mockResolvedValue({ outcome: 'invalid' }),
      revoke: jest.fn().mockResolvedValue(true),
      revokeAll: jest.fn().mockResolvedValue(1),
    };
    hashPassword = jest.fn().mockResolvedValue('argon2-password-hash');
    verifyPassword = jest.fn().mockResolvedValue(false);
    passwordHasher = {
      hash: hashPassword,
      verify: verifyPassword,
    };
    sendVerification = jest.fn().mockResolvedValue(undefined);
    sendPasswordReset = jest.fn().mockResolvedValue(undefined);
    emailSender = {
      sendVerification,
      sendPasswordReset,
      sendPasswordChanged: jest.fn().mockResolvedValue(undefined),
    };
    accessTokens = {
      sign: jest.fn().mockResolvedValue('signed-access-token'),
    };
    const settings: Record<string, number> = {
      'auth.emailVerificationTtlHours': 24,
      'auth.passwordResetTtlMinutes': 30,
      'auth.refresh.inactivityDays': 30,
      'auth.refresh.absoluteDays': 90,
      'auth.jwt.accessTtlSeconds': 900,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        VerificationTokenFactory,
        RefreshTokenService,
        { provide: USERS_REPOSITORY, useValue: users },
        { provide: AUTH_SESSION_REPOSITORY, useValue: sessions },
        { provide: PASSWORD_HASHER, useValue: passwordHasher },
        {
          provide: PasswordPolicyService,
          useValue: { assertAllowed: jest.fn().mockResolvedValue(undefined) },
        },
        { provide: EMAIL_SENDER, useValue: emailSender },
        { provide: AccessTokenService, useValue: accessTokens },
        {
          provide: ConfigService,
          useValue: { getOrThrow: (key: string) => settings[key] },
        },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  it('hashes a password, stores a verification hash, and emails only the raw token', async () => {
    const result = await service.register({
      email: 'employee@example.com',
      password: 'a long password kept exactly',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
    });

    expect(hashPassword).toHaveBeenCalledWith('a long password kept exactly');
    const persisted = users.createUnverified.mock.calls[0][0];
    const emailedToken = sendVerification.mock.calls[0][1];
    expect(persisted.verificationTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(emailedToken).not.toBe(persisted.verificationTokenHash);
    expect(result).toEqual(REGISTRATION_RESPONSE);
  });

  it('uses the same response and performs hashing for an existing email', async () => {
    users.createUnverified.mockResolvedValue('email-exists');

    const result = await service.register({
      email: 'employee@example.com',
      password: 'a long duplicate password',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
    });

    expect(hashPassword).toHaveBeenCalledTimes(1);
    expect(sendVerification).not.toHaveBeenCalled();
    expect(result).toEqual(REGISTRATION_RESPONSE);
  });

  it('creates a session and token pair for verified valid credentials', async () => {
    users.findForAuthentication.mockResolvedValue({
      id: 'user-id',
      email: 'employee@example.com',
      passwordHash: 'stored-password-hash',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
      emailVerifiedAt: new Date(),
      status: 'ACTIVE',
    });
    verifyPassword.mockResolvedValue(true);

    const result = await service.login(
      { email: 'employee@example.com', password: 'valid long password' },
      { ipAddress: '127.0.0.1' },
    );

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      accessToken: 'signed-access-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    expect(result.refreshToken).toContain('.');
  });

  it('performs a dummy password verification for an unknown account', async () => {
    await expect(
      service.login(
        { email: 'unknown@example.com', password: 'invalid long password' },
        {},
      ),
    ).rejects.toMatchObject({ status: 401 });

    expect(verifyPassword).toHaveBeenCalledTimes(1);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('keeps forgot-password neutral for an unknown account', async () => {
    await expect(
      service.forgotPassword({ email: 'unknown@example.com' }),
    ).resolves.toEqual(FORGOT_PASSWORD_RESPONSE);
    expect(sendPasswordReset).not.toHaveBeenCalled();
  });
});
