import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { PlatformInfo } from '@sn/shared';
import type { Request } from 'express';
import { Public } from '../../common/auth/decorators';
import { ApiError } from '../../common/http/api-error';
import { PublicPlatformService } from './public-platform.service';

/** Rutas públicas de la plataforma, fuera de una organización. Sin registro público (D141). */
@Controller()
export class PublicPlatformController {
  constructor(private readonly platform: PublicPlatformService) {}

  @Public()
  @Get('public/platform')
  info(@Req() req: Request): Promise<PlatformInfo> {
    return this.platform.platformInfo(req.hostname);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('auth/verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verifyEmail(@Body() body: { token?: unknown }): Promise<void> {
    const token = typeof body?.token === 'string' ? body.token : '';
    if (token.length < 20 || token.length > 200 || !(await this.platform.verifyEmail(token))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'invalid_token', 'El enlace no sirve o ya venció.');
    }
  }
}
