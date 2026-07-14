import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentPrincipal } from './access/current-principal.decorator';
import type { AuthPrincipal } from './access/auth-principal';
import { Public } from './access/public.decorator';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import {
  EmailDto,
  OpaqueTokenDto,
  RefreshTokenDto,
  ResetPasswordDto,
} from './dto/token.dto';
import type { ClientContext } from './sessions/auth-session.repository';

const AUTH_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  register(@Body() input: RegisterDto) {
    return this.authService.register(input);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() input: LoginDto, @Req() request: Request) {
    return this.authService.login(input, this.clientContext(request));
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() input: RefreshTokenDto, @Req() request: Request) {
    return this.authService.refresh(input, this.clientContext(request));
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Body() input: RefreshTokenDto,
  ): Promise<void> {
    await this.authService.logout(principal, input);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(@CurrentPrincipal() principal: AuthPrincipal): Promise<void> {
    await this.authService.logoutAll(principal);
  }

  @Get('me')
  me(@CurrentPrincipal() principal: AuthPrincipal) {
    return this.authService.me(principal);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  verifyEmail(@Body() input: OpaqueTokenDto) {
    return this.authService.verifyEmail(input);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('resend-verification')
  @HttpCode(HttpStatus.ACCEPTED)
  resendVerification(@Body() input: EmailDto) {
    return this.authService.resendVerification(input);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  forgotPassword(@Body() input: EmailDto) {
    return this.authService.forgotPassword(input);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() input: ResetPasswordDto) {
    return this.authService.resetPassword(input);
  }

  private clientContext(request: Request): ClientContext {
    const userAgent = request.headers['user-agent'];
    return {
      ...(typeof userAgent === 'string' ? { userAgent } : {}),
      ...(request.ip ? { ipAddress: request.ip } : {}),
    };
  }
}
