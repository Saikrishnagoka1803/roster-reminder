import { Test, TestingModule } from '@nestjs/testing';
import { AppConfigModule } from '../src/config/app-config.module';
import { DatabaseModule } from '../src/database/database.module';
import { PrismaService } from '../src/database/prisma.service';
import { UsersModule } from '../src/users/users.module';
import {
  USERS_REPOSITORY,
  UsersRepository,
} from '../src/users/users.repository';

describe('Registration persistence integration', () => {
  let module: TestingModule;
  let database: PrismaService;
  let users: UsersRepository;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule, UsersModule],
    }).compile();
    database = module.get(PrismaService);
    users = module.get(USERS_REPOSITORY);
  });

  beforeEach(async () => {
    await database.user.deleteMany();
  });

  afterAll(async () => {
    await database.user.deleteMany();
    await module.close();
  });

  it('creates the user and verification token in one transaction', async () => {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1_000);

    await expect(
      users.createUnverified({
        email: 'employee@example.com',
        passwordHash: 'argon2-password-hash',
        displayName: 'Test Employee',
        defaultTimezone: 'Europe/Dublin',
        verificationTokenHash: 'verification-token-hash',
        verificationExpiresAt: expiresAt,
      }),
    ).resolves.toBe('created');

    const user = await database.user.findUniqueOrThrow({
      where: { email: 'employee@example.com' },
      include: { emailVerificationTokens: true },
    });

    expect(user).toMatchObject({
      passwordHash: 'argon2-password-hash',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
      emailVerifiedAt: null,
      status: 'ACTIVE',
    });
    expect(user.emailVerificationTokens).toHaveLength(1);
    expect(user.emailVerificationTokens[0]).toMatchObject({
      tokenHash: 'verification-token-hash',
      expiresAt,
      consumedAt: null,
    });
  });

  it('reports an existing email without creating another token', async () => {
    const baseInput = {
      email: 'Employee@Example.com',
      passwordHash: 'argon2-password-hash',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
      verificationTokenHash: 'first-verification-token-hash',
      verificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1_000),
    };
    await users.createUnverified(baseInput);

    await expect(
      users.createUnverified({
        ...baseInput,
        email: 'employee@example.com',
        verificationTokenHash: 'second-verification-token-hash',
      }),
    ).resolves.toBe('email-exists');
    await expect(
      Promise.all([
        database.user.count(),
        database.emailVerificationToken.count(),
      ]),
    ).resolves.toEqual([1, 1]);
  });

  it('rolls back the user when verification-token creation fails', async () => {
    const baseInput = {
      email: 'first@example.com',
      passwordHash: 'argon2-password-hash',
      displayName: 'First Employee',
      defaultTimezone: 'Europe/Dublin',
      verificationTokenHash: 'shared-verification-token-hash',
      verificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1_000),
    };
    await users.createUnverified(baseInput);

    await expect(
      users.createUnverified({
        ...baseInput,
        email: 'second@example.com',
        displayName: 'Second Employee',
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      database.user.findUnique({ where: { email: 'second@example.com' } }),
    ).resolves.toBeNull();
  });
});
