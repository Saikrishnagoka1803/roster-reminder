import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { EmailModule } from '../email/email.module';
import { UsersModule } from '../users/users.module';
import { AccessTokenGuard } from './access/access-token.guard';
import { AccessTokenService } from './access/access-token.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { Argon2PasswordHasher } from './password/argon2-password-hasher';
import { HibpPasswordCompromiseChecker } from './password/hibp-password-compromise-checker';
import { LocalPasswordCompromiseChecker } from './password/local-password-compromise-checker';
import { PASSWORD_COMPROMISE_CHECKER } from './password/password-compromise-checker';
import { PASSWORD_HASHER } from './password/password-hasher';
import { PasswordPolicyService } from './password/password-policy.service';
import { AUTH_SESSION_REPOSITORY } from './sessions/auth-session.repository';
import { PrismaAuthSessionRepository } from './sessions/prisma-auth-session.repository';
import { RefreshTokenService } from './tokens/refresh-token.service';
import { VerificationTokenFactory } from './tokens/verification-token-factory';

@Module({
  imports: [
    UsersModule,
    EmailModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('auth.jwt.secret'),
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AccessTokenService,
    Argon2PasswordHasher,
    PasswordPolicyService,
    PrismaAuthSessionRepository,
    RefreshTokenService,
    VerificationTokenFactory,
    {
      provide: PASSWORD_HASHER,
      useExisting: Argon2PasswordHasher,
    },
    {
      provide: PASSWORD_COMPROMISE_CHECKER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.getOrThrow<string>('auth.passwordCompromiseDriver') === 'hibp'
          ? new HibpPasswordCompromiseChecker()
          : new LocalPasswordCompromiseChecker(),
    },
    {
      provide: AUTH_SESSION_REPOSITORY,
      useExisting: PrismaAuthSessionRepository,
    },
    {
      provide: APP_GUARD,
      useClass: AccessTokenGuard,
    },
  ],
})
export class AuthModule {}
