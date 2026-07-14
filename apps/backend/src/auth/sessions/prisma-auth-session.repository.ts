import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  AuthSessionRepository,
  CreatedSession,
  CreateSessionInput,
  RevokeSessionInput,
  RotateSessionInput,
  RotateSessionResult,
} from './auth-session.repository';

const hashesMatch = (storedHash: string, candidateHash: string): boolean => {
  const stored = Buffer.from(storedHash, 'hex');
  const candidate = Buffer.from(candidateHash, 'hex');
  return (
    stored.length === candidate.length && timingSafeEqual(stored, candidate)
  );
};

@Injectable()
export class PrismaAuthSessionRepository implements AuthSessionRepository {
  constructor(private readonly database: PrismaService) {}

  create(input: CreateSessionInput): Promise<CreatedSession> {
    return this.database.authSession.create({
      data: input,
      select: {
        id: true,
        userId: true,
        familyId: true,
        absoluteExpiresAt: true,
      },
    });
  }

  rotate(input: RotateSessionInput): Promise<RotateSessionResult> {
    return this.database.$transaction(async (transaction) => {
      const current = await transaction.authSession.findUnique({
        where: { refreshSelector: input.selector },
      });
      if (!current || !hashesMatch(current.refreshTokenHash, input.tokenHash)) {
        return { outcome: 'invalid' };
      }

      if (current.revokedAt) {
        await transaction.authSession.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: input.now, revokeReason: 'refresh-replay' },
        });
        return { outcome: 'replayed' };
      }

      if (
        current.expiresAt <= input.now ||
        current.absoluteExpiresAt <= input.now
      ) {
        await transaction.authSession.update({
          where: { id: current.id },
          data: { revokedAt: input.now, revokeReason: 'expired' },
        });
        return { outcome: 'invalid' };
      }

      const revoked = await transaction.authSession.updateMany({
        where: { id: current.id, revokedAt: null },
        data: {
          revokedAt: input.now,
          revokeReason: 'rotated',
          lastUsedAt: input.now,
        },
      });
      if (revoked.count !== 1) {
        await transaction.authSession.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: input.now, revokeReason: 'refresh-replay' },
        });
        return { outcome: 'replayed' };
      }

      const expiresAt =
        input.replacementExpiresAt < current.absoluteExpiresAt
          ? input.replacementExpiresAt
          : current.absoluteExpiresAt;
      const session = await transaction.authSession.create({
        data: {
          userId: current.userId,
          familyId: current.familyId,
          refreshSelector: input.replacementSelector,
          refreshTokenHash: input.replacementTokenHash,
          userAgent: input.userAgent,
          ipAddress: input.ipAddress,
          expiresAt,
          absoluteExpiresAt: current.absoluteExpiresAt,
        },
        select: {
          id: true,
          userId: true,
          familyId: true,
          absoluteExpiresAt: true,
        },
      });
      return { outcome: 'rotated', session };
    });
  }

  async revoke(input: RevokeSessionInput): Promise<boolean> {
    const session = await this.database.authSession.findUnique({
      where: { refreshSelector: input.selector },
      select: {
        id: true,
        userId: true,
        refreshTokenHash: true,
        revokedAt: true,
      },
    });
    if (
      !session ||
      session.userId !== input.userId ||
      session.revokedAt ||
      !hashesMatch(session.refreshTokenHash, input.tokenHash)
    ) {
      return false;
    }

    const revoked = await this.database.authSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: input.now, revokeReason: 'logout' },
    });
    return revoked.count === 1;
  }

  async revokeAll(userId: string, now: Date, reason: string): Promise<number> {
    const result = await this.database.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now, revokeReason: reason },
    });
    return result.count;
  }
}
