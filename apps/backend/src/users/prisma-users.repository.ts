import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  AccountEmailTarget,
  AuthenticationUser,
  CreateUnverifiedUserInput,
  CreateUnverifiedUserResult,
  PublicUser,
  SingleUseTokenInput,
  UsersRepository,
} from './users.repository';

@Injectable()
export class PrismaUsersRepository implements UsersRepository {
  constructor(private readonly database: PrismaService) {}

  async createUnverified(
    input: CreateUnverifiedUserInput,
  ): Promise<CreateUnverifiedUserResult> {
    try {
      await this.database.$transaction(async (transaction) => {
        const user = await transaction.user.create({
          data: {
            email: input.email,
            passwordHash: input.passwordHash,
            displayName: input.displayName,
            defaultTimezone: input.defaultTimezone,
          },
          select: { id: true },
        });

        await transaction.emailVerificationToken.create({
          data: {
            userId: user.id,
            tokenHash: input.verificationTokenHash,
            expiresAt: input.verificationExpiresAt,
          },
        });
      });

      return 'created';
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existingUser = await this.database.user.findUnique({
          where: { email: input.email },
          select: { id: true },
        });

        if (existingUser) {
          return 'email-exists';
        }
      }

      throw error;
    }
  }

  findForAuthentication(email: string): Promise<AuthenticationUser | null> {
    return this.database.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        displayName: true,
        defaultTimezone: true,
        emailVerifiedAt: true,
        status: true,
      },
    });
  }

  findPublicById(id: string): Promise<PublicUser | null> {
    return this.database.user.findFirst({
      where: { id, status: 'ACTIVE' },
      select: {
        id: true,
        email: true,
        displayName: true,
        defaultTimezone: true,
        emailVerifiedAt: true,
      },
    });
  }

  verifyEmailToken(tokenHash: string, now: Date): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const token = await transaction.emailVerificationToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true },
      });
      if (!token) {
        return false;
      }

      const consumed = await transaction.emailVerificationToken.updateMany({
        where: {
          id: token.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        return false;
      }

      await transaction.user.update({
        where: { id: token.userId },
        data: { emailVerifiedAt: now },
      });
      return true;
    });
  }

  replaceEmailVerificationToken(
    input: SingleUseTokenInput,
  ): Promise<AccountEmailTarget | null> {
    return this.database.$transaction(async (transaction) => {
      const user = await transaction.user.findFirst({
        where: {
          email: input.email,
          emailVerifiedAt: null,
          status: 'ACTIVE',
        },
        select: { id: true, email: true, displayName: true },
      });
      if (!user) {
        return null;
      }

      await transaction.emailVerificationToken.deleteMany({
        where: { userId: user.id, consumedAt: null },
      });
      await transaction.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        },
      });
      return { email: user.email, displayName: user.displayName };
    });
  }

  createPasswordResetToken(
    input: SingleUseTokenInput,
  ): Promise<AccountEmailTarget | null> {
    return this.database.$transaction(async (transaction) => {
      const user = await transaction.user.findFirst({
        where: { email: input.email, status: 'ACTIVE' },
        select: { id: true, email: true, displayName: true },
      });
      if (!user) {
        return null;
      }

      await transaction.passwordResetToken.deleteMany({
        where: { userId: user.id, consumedAt: null },
      });
      await transaction.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        },
      });
      return { email: user.email, displayName: user.displayName };
    });
  }

  resetPassword(
    tokenHash: string,
    passwordHash: string,
    now: Date,
  ): Promise<AccountEmailTarget | null> {
    return this.database.$transaction(async (transaction) => {
      const token = await transaction.passwordResetToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          user: {
            select: { id: true, email: true, displayName: true, status: true },
          },
        },
      });
      if (!token || token.user.status !== 'ACTIVE') {
        return null;
      }

      const consumed = await transaction.passwordResetToken.updateMany({
        where: {
          id: token.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        return null;
      }

      await transaction.user.update({
        where: { id: token.user.id },
        data: { passwordHash },
      });
      await transaction.authSession.updateMany({
        where: { userId: token.user.id, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'password-reset' },
      });

      return {
        email: token.user.email,
        displayName: token.user.displayName,
      };
    });
  }
}
