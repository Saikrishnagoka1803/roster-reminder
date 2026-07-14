import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthPrincipal } from './auth-principal';

interface AccessTokenPayload {
  sub: string;
  sessionId: string;
  type: 'access';
}

@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async sign(principal: AuthPrincipal): Promise<string> {
    return this.jwt.signAsync(
      {
        sub: principal.userId,
        sessionId: principal.sessionId,
        type: 'access',
      } satisfies AccessTokenPayload,
      {
        issuer: this.config.getOrThrow<string>('auth.jwt.issuer'),
        audience: this.config.getOrThrow<string>('auth.jwt.audience'),
        expiresIn: this.config.getOrThrow<number>('auth.jwt.accessTtlSeconds'),
      },
    );
  }

  async verify(token: string): Promise<AuthPrincipal> {
    const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
      issuer: this.config.getOrThrow<string>('auth.jwt.issuer'),
      audience: this.config.getOrThrow<string>('auth.jwt.audience'),
    });
    if (
      payload.type !== 'access' ||
      typeof payload.sub !== 'string' ||
      typeof payload.sessionId !== 'string'
    ) {
      throw new Error('Invalid access-token claims.');
    }

    return { userId: payload.sub, sessionId: payload.sessionId };
  }
}
