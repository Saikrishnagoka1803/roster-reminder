import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { AccessTokenService } from './access-token.service';
import { AuthPrincipal } from './auth-principal';
import { IS_PUBLIC_KEY } from './public.decorator';

type AuthenticatedRequest = Request & { principal?: AuthPrincipal };

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const token = authorization.slice('Bearer '.length);
    if (!token || token.includes(' ')) {
      throw new UnauthorizedException('Authentication is required.');
    }

    try {
      request.principal = await this.accessTokens.verify(token);
      return true;
    } catch {
      throw new UnauthorizedException('Authentication is required.');
    }
  }
}
