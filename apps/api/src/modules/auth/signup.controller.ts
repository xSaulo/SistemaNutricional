import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PlatformInfo, SignupInput, SignupResult, signupSchema, SlugAvailability } from '@sn/shared';
import type { Request } from 'express';
import { Public } from '../../common/auth/decorators';
import { ApiError } from '../../common/http/api-error';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { SignupService } from './signup.service';

/** Registro de organizaciones nuevas desde el sitio de la plataforma. */
@Controller()
export class SignupController {
  constructor(private readonly signups: SignupService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('public/signup')
  signup(@Body(new ZodBody(signupSchema)) body: SignupInput, @Req() req: Request): Promise<SignupResult> {
    return this.signups.signup(body, { hostname: req.hostname, ip: req.ip, userAgent: req.get('user-agent') ?? undefined, requestId: req.requestId });
  }

  @Public()
  @Get('public/platform')
  platform(@Req() req: Request): Promise<PlatformInfo> {
    return this.signups.platformInfo(req.hostname);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('public/slug-availability')
  slug(@Query('slug') slug: string | undefined): Promise<SlugAvailability> {
    return this.signups.slugAvailability(slug ?? '');
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('auth/verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verifyEmail(@Body() body: { token?: unknown }): Promise<void> {
    const token = typeof body?.token === 'string' ? body.token : '';
    if (token.length < 20 || token.length > 200 || !(await this.signups.verifyEmail(token))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'invalid_token', 'El enlace no sirve o ya venció.');
    }
  }
}
