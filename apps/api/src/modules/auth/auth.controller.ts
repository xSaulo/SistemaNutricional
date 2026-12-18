import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ForgotPasswordInput,
  forgotPasswordSchema,
  LoginInput,
  type LoginResult,
  loginSchema,
  type MfaEnrollment,
  MfaSetupConfirmInput,
  mfaSetupConfirmSchema,
  MfaSetupInput,
  mfaSetupSchema,
  type MfaSetupResult,
  MfaVerifyInput,
  mfaVerifySchema,
  ResetPasswordInput,
  resetPasswordSchema,
  SessionInfo,
  SwitchProfileInput,
  switchProfileSchema,
} from '@sn/shared';
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ACCESS_COOKIE, clearSessionCookies, REFRESH_COOKIE, setSessionCookies } from '../../common/auth/cookies';
import { AllowRestricted, CurrentActor, NoTenantTransaction, Public } from '../../common/auth/decorators';
import { TokenService } from '../../common/auth/token.service';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ENV, Env } from '../../config/env';
import { AccessService } from './access.service';
import { AuthService, IssuedSession, RequestMeta } from './auth.service';

function meta(req: Request): RequestMeta {
  return {
    hostname: req.hostname,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
    requestId: req.requestId,
  };
}

/** Límite de intentos por IP en las rutas de acceso: 10 por minuto. */
const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly auth: AuthService,
    private readonly access: AccessService,
    private readonly tokens: TokenService,
  ) {}

  private setCookies(res: Response, issued: IssuedSession): SessionInfo {
    setSessionCookies(res, {
      access: issued.accessToken,
      accessTtlSeconds: this.tokens.accessTtlSeconds,
      refresh: issued.refreshToken,
      refreshExpiresAt: issued.refreshExpiresAt,
      secure: this.env.COOKIE_SECURE,
    });
    return issued.info;
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body(new ZodBody(loginSchema)) body: LoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<LoginResult> {
    const result = await this.auth.login(body.email, body.password, meta(req));
    // Sin cookies hasta pasar el segundo factor: solo el paso intermedio.
    if ('challenge' in result) return result;
    return this.setCookies(res, result);
  }

  /** Segundo paso: el código de la app autenticadora o uno de recuperación. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('mfa/verify')
  @HttpCode(HttpStatus.OK)
  async verifyMfa(@Body(new ZodBody(mfaVerifySchema)) body: MfaVerifyInput, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<SessionInfo> {
    return this.setCookies(res, await this.auth.verifyMfa(body.challenge, body.code, meta(req)));
  }

  /** La organización exige el segundo factor y la persona no lo tiene: se configura antes de entrar. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('mfa/setup')
  @HttpCode(HttpStatus.OK)
  setupMfa(@Body(new ZodBody(mfaSetupSchema)) body: MfaSetupInput, @Req() req: Request): Promise<MfaEnrollment> {
    return this.auth.startMfaSetup(body.challenge, meta(req));
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('mfa/setup/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmMfaSetup(
    @Body(new ZodBody(mfaSetupConfirmSchema)) body: MfaSetupConfirmInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MfaSetupResult> {
    const { issued, recoveryCodes } = await this.auth.confirmMfaSetup(body.challenge, body.code, meta(req));
    return { session: this.setCookies(res, issued), recoveryCodes };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<SessionInfo> {
    try {
      return this.setCookies(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE], meta(req)));
    } catch (err) {
      if (err instanceof ApiError && err.getStatus() === HttpStatus.UNAUTHORIZED) clearSessionCookies(res, this.env.COOKIE_SECURE);
      throw err;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    clearSessionCookies(res, this.env.COOKIE_SECURE);
  }

  /** Quién soy, con qué perfil y qué puedo hacer. Verificado en esta misma petición. */
  @AllowRestricted()
  @Get('me')
  me(@Req() req: Request, @CurrentActor() actor: Actor): SessionInfo {
    return this.access.toSessionInfo(req.accessGrant!, actor.kind);
  }

  @NoTenantTransaction()
  @Post('switch-profile')
  @HttpCode(HttpStatus.OK)
  async switchProfile(
    @Body(new ZodBody(switchProfileSchema)) body: SwitchProfileInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionInfo> {
    const claims = req.auth;
    if (!claims) throw ApiError.unauthenticated();
    const { info, accessToken } = await this.auth.switchKind(claims, body.kind);
    res.cookie(ACCESS_COOKIE, accessToken, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/api',
      maxAge: this.tokens.accessTtlSeconds * 1000,
    });
    return info;
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  async forgotPassword(@Body(new ZodBody(forgotPasswordSchema)) body: ForgotPasswordInput, @Req() req: Request): Promise<{ message: string }> {
    await this.auth.forgotPassword(body.email, meta(req));
    return { message: 'Si el correo tiene una cuenta aquí, te enviamos un enlace para restablecer la contraseña.' };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body(new ZodBody(resetPasswordSchema)) body: ResetPasswordInput, @Req() req: Request): Promise<void> {
    await this.auth.resetPassword(body.token, body.password, meta(req));
  }
}
