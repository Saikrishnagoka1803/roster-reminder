import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { EMAIL_SENDER } from '../email/email-sender';
import type { EmailSender } from '../email/email-sender';
import { USERS_REPOSITORY } from '../users/users.repository';
import type { PublicUser, UsersRepository } from '../users/users.repository';
import { AccessTokenService } from './access/access-token.service';
import type { AuthPrincipal } from './access/auth-principal';
import { LoginDto } from './dto/login.dto';
import {
  EmailDto,
  OpaqueTokenDto,
  RefreshTokenDto,
  ResetPasswordDto,
} from './dto/token.dto';
import { RegisterDto } from './dto/register.dto';
import { PASSWORD_HASHER } from './password/password-hasher';
import type { PasswordHasher } from './password/password-hasher';
import { PasswordPolicyService } from './password/password-policy.service';
import { AUTH_SESSION_REPOSITORY } from './sessions/auth-session.repository';
import type {
  AuthSessionRepository,
  ClientContext,
} from './sessions/auth-session.repository';
import { RefreshTokenService } from './tokens/refresh-token.service';
import { VerificationTokenFactory } from './tokens/verification-token-factory';

const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$BLKSa3KpMPVssdoYxIZcXA$jXOzXaVpiR9FRp5G3nz8eGWlET95jFxp+S7k/EpSEag';

export const REGISTRATION_RESPONSE = {
  message:
    'If registration can be completed for this email, check your inbox for a verification link.',
} as const;
export const RESEND_VERIFICATION_RESPONSE = {
  message:
    'If an unverified account exists for this email, a verification link will be sent.',
} as const;
export const FORGOT_PASSWORD_RESPONSE = {
  message: 'If an eligible account exists, a password-reset link will be sent.',
} as const;
export const VERIFIED_RESPONSE = {
  message: 'Email verified successfully.',
} as const;
export const PASSWORD_RESET_RESPONSE = {
  message: 'Password reset successfully.',
} as const;

export interface SessionResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(USERS_REPOSITORY)
    private readonly users: UsersRepository,
    @Inject(AUTH_SESSION_REPOSITORY)
    private readonly sessions: AuthSessionRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @Inject(EMAIL_SENDER)
    private readonly emailSender: EmailSender,
    private readonly passwordPolicy: PasswordPolicyService,
    private readonly verificationTokens: VerificationTokenFactory,
    private readonly refreshTokens: RefreshTokenService,
    private readonly accessTokens: AccessTokenService,
    private readonly config: ConfigService,
  ) {}

  async register(input: RegisterDto): Promise<typeof REGISTRATION_RESPONSE> {
    await this.passwordPolicy.assertAllowed(input.password);
    const passwordHash = await this.passwordHasher.hash(input.password);
    const verificationToken = this.verificationTokens.create();
    const result = await this.users.createUnverified({
      email: input.email,
      passwordHash,
      displayName: input.displayName,
      defaultTimezone: input.defaultTimezone,
      verificationTokenHash: verificationToken.tokenHash,
      verificationExpiresAt: this.emailVerificationExpiry(),
    });

    if (result === 'created') {
      await this.deliverEmail('verification', () =>
        this.emailSender.sendVerification(
          { email: input.email, displayName: input.displayName },
          verificationToken.rawToken,
        ),
      );
    }

    return REGISTRATION_RESPONSE;
  }

  async login(
    input: LoginDto,
    context: ClientContext,
  ): Promise<SessionResponse> {
    const user = await this.users.findForAuthentication(input.email);
    const passwordMatches = await this.passwordHasher.verify(
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
      input.password,
    );
    if (
      !user ||
      !passwordMatches ||
      user.status !== 'ACTIVE' ||
      !user.emailVerifiedAt
    ) {
      this.logger.warn('Authentication attempt rejected.');
      throw new UnauthorizedException('Invalid email or password.');
    }

    const now = new Date();
    const refreshCredential = this.refreshTokens.create();
    const absoluteExpiresAt = this.addDays(
      now,
      this.config.getOrThrow<number>('auth.refresh.absoluteDays'),
    );
    const session = await this.sessions.create({
      userId: user.id,
      familyId: randomUUID(),
      refreshSelector: refreshCredential.selector,
      refreshTokenHash: refreshCredential.tokenHash,
      expiresAt: this.addDays(
        now,
        this.config.getOrThrow<number>('auth.refresh.inactivityDays'),
      ),
      absoluteExpiresAt,
      ...context,
    });

    return this.sessionResponse(
      { userId: user.id, sessionId: session.id },
      refreshCredential.rawToken,
    );
  }

  async refresh(
    input: RefreshTokenDto,
    context: ClientContext,
  ): Promise<SessionResponse> {
    const current = this.refreshTokens.parse(input.refreshToken);
    if (!current) {
      throw new UnauthorizedException('Invalid refresh token.');
    }

    const replacement = this.refreshTokens.create();
    const now = new Date();
    const result = await this.sessions.rotate({
      selector: current.selector,
      tokenHash: current.tokenHash,
      replacementSelector: replacement.selector,
      replacementTokenHash: replacement.tokenHash,
      replacementExpiresAt: this.addDays(
        now,
        this.config.getOrThrow<number>('auth.refresh.inactivityDays'),
      ),
      now,
      ...context,
    });

    if (result.outcome !== 'rotated') {
      if (result.outcome === 'replayed') {
        this.logger.warn(
          'Refresh-token replay detected; session family revoked.',
        );
      }
      throw new UnauthorizedException('Invalid refresh token.');
    }

    return this.sessionResponse(
      {
        userId: result.session.userId,
        sessionId: result.session.id,
      },
      replacement.rawToken,
    );
  }

  async logout(
    principal: AuthPrincipal,
    input: RefreshTokenDto,
  ): Promise<void> {
    const token = this.refreshTokens.parse(input.refreshToken);
    if (!token) {
      return;
    }
    await this.sessions.revoke({
      userId: principal.userId,
      selector: token.selector,
      tokenHash: token.tokenHash,
      now: new Date(),
    });
  }

  async logoutAll(principal: AuthPrincipal): Promise<void> {
    await this.sessions.revokeAll(principal.userId, new Date(), 'logout-all');
  }

  async me(principal: AuthPrincipal): Promise<PublicUser> {
    const user = await this.users.findPublicById(principal.userId);
    if (!user) {
      throw new UnauthorizedException('Authentication is required.');
    }
    return user;
  }

  async verifyEmail(input: OpaqueTokenDto): Promise<typeof VERIFIED_RESPONSE> {
    const verified = await this.users.verifyEmailToken(
      this.verificationTokens.hash(input.token),
      new Date(),
    );
    if (!verified) {
      throw new BadRequestException(
        'The verification token is invalid or expired.',
      );
    }
    return VERIFIED_RESPONSE;
  }

  async resendVerification(
    input: EmailDto,
  ): Promise<typeof RESEND_VERIFICATION_RESPONSE> {
    const token = this.verificationTokens.create();
    const account = await this.users.replaceEmailVerificationToken({
      email: input.email,
      tokenHash: token.tokenHash,
      expiresAt: this.emailVerificationExpiry(),
    });
    if (account) {
      await this.deliverEmail('verification', () =>
        this.emailSender.sendVerification(account, token.rawToken),
      );
    }
    return RESEND_VERIFICATION_RESPONSE;
  }

  async forgotPassword(
    input: EmailDto,
  ): Promise<typeof FORGOT_PASSWORD_RESPONSE> {
    const token = this.verificationTokens.create();
    const ttlMinutes = this.config.getOrThrow<number>(
      'auth.passwordResetTtlMinutes',
    );
    const account = await this.users.createPasswordResetToken({
      email: input.email,
      tokenHash: token.tokenHash,
      expiresAt: new Date(Date.now() + ttlMinutes * 60 * 1_000),
    });
    if (account) {
      await this.deliverEmail('password-reset', () =>
        this.emailSender.sendPasswordReset(account, token.rawToken),
      );
    }
    return FORGOT_PASSWORD_RESPONSE;
  }

  async resetPassword(
    input: ResetPasswordDto,
  ): Promise<typeof PASSWORD_RESET_RESPONSE> {
    await this.passwordPolicy.assertAllowed(input.password);
    const passwordHash = await this.passwordHasher.hash(input.password);
    const account = await this.users.resetPassword(
      this.verificationTokens.hash(input.token),
      passwordHash,
      new Date(),
    );
    if (!account) {
      throw new BadRequestException('The reset token is invalid or expired.');
    }

    await this.deliverEmail('password-changed', () =>
      this.emailSender.sendPasswordChanged(account),
    );
    return PASSWORD_RESET_RESPONSE;
  }

  private async sessionResponse(
    principal: AuthPrincipal,
    refreshToken: string,
  ): Promise<SessionResponse> {
    return {
      accessToken: await this.accessTokens.sign(principal),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.config.getOrThrow<number>('auth.jwt.accessTtlSeconds'),
    };
  }

  private emailVerificationExpiry(): Date {
    const ttlHours = this.config.getOrThrow<number>(
      'auth.emailVerificationTtlHours',
    );
    return new Date(Date.now() + ttlHours * 60 * 60 * 1_000);
  }

  private addDays(date: Date, days: number): Date {
    return new Date(date.getTime() + days * 24 * 60 * 60 * 1_000);
  }

  private async deliverEmail(
    event: string,
    operation: () => Promise<void>,
  ): Promise<void> {
    try {
      await operation();
    } catch {
      this.logger.error(`Account email delivery failed for event: ${event}.`);
    }
  }
}
