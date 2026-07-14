import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { AppConfigModule } from '../src/config/app-config.module';
import { DatabaseModule } from '../src/database/database.module';
import { PrismaService } from '../src/database/prisma.service';

describe('F1 authentication data model integration', () => {
  let module: TestingModule;
  let database: PrismaService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule],
    }).compile();
    database = module.get(PrismaService);
  });

  beforeEach(async () => {
    await database.user.deleteMany();
  });

  afterAll(async () => {
    await database.user.deleteMany();
    await module.close();
  });

  it('enforces case-insensitive email uniqueness in PostgreSQL', async () => {
    await createUser(database, 'Employee@Example.com');

    await expect(
      createUser(database, 'employee@example.com'),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });

  it('removes authentication records when their user is deleted', async () => {
    const user = await createUser(database, 'employee@example.com');
    const now = Date.now();

    await database.authSession.create({
      data: {
        userId: user.id,
        familyId: randomUUID(),
        refreshSelector: 'session-selector',
        refreshTokenHash: 'session-token-hash',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1_000),
        absoluteExpiresAt: new Date(now + 90 * 24 * 60 * 60 * 1_000),
      },
    });
    await database.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: 'verification-token-hash',
        expiresAt: new Date(now + 24 * 60 * 60 * 1_000),
      },
    });
    await database.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: 'reset-token-hash',
        expiresAt: new Date(now + 30 * 60 * 1_000),
      },
    });

    await database.user.delete({ where: { id: user.id } });

    await expect(
      Promise.all([
        database.authSession.count({ where: { userId: user.id } }),
        database.emailVerificationToken.count({ where: { userId: user.id } }),
        database.passwordResetToken.count({ where: { userId: user.id } }),
      ]),
    ).resolves.toEqual([0, 0, 0]);
  });
});

const createUser = (database: PrismaService, email: string) =>
  database.user.create({
    data: {
      email,
      passwordHash: 'not-a-real-password-hash',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
    },
  });
