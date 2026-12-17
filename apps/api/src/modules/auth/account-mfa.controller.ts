import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req } from '@nestjs/common';
import {
  ERROR_CODES,
  MfaCodeInput,
  mfaCodeInputSchema,
  MfaDisableInput,
  mfaDisableSchema,
  type MfaEnrollment,
  type MfaRecoveryCodes,
  type MfaStatus,
} from '@sn/shared';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { NoTenantTransaction } from '../../common/auth/decorators';
import { ApiError } from '../../common/http/api-error';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { MailService, OutgoingMail } from '../mail/mail.service';
import { AccessService } from './access.service';
import { AuthService } from './auth.service';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { UsersService } from './users.service';

const THROTTLE = { default: { limit: 10, ttl: 60_000 } };

const badCode = () => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'El código no coincide.', { code: 'El código no coincide.' });

/**
 * «Mi cuenta → Seguridad»: el segundo factor de la propia cuenta, para el
 * equipo y para los clientes del portal. Las tablas son de la cuenta, así que
 * corre en transacciones de sistema, siempre sobre la persona de la sesión.
 */
@NoTenantTransaction()
@Controller('account/mfa')
export class AccountMfaController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly mfa: MfaService,
    private readonly access: AccessService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  private claims(req: Request) {
    if (!req.auth) throw ApiError.unauthenticated();
    return req.auth;
  }

  /** La organización lo exige y la persona es parte del equipo. */
  private async context(userId: string, orgId: string) {
    const grant = await this.access.evaluate(userId, orgId);
    if (typeof grant === 'string') throw ApiError.forbidden('Tu cuenta no tiene acceso a esta organización.');
    return {
      required: !!grant.membership && grant.organization.requireMemberMfa,
      orgName: grant.organization.name,
      email: grant.user.email,
    };
  }

  private record(req: Request, orgId: string, userId: string, change: Record<string, unknown>) {
    return this.audit.record({
      organizationId: orgId,
      actorUserId: userId,
      actorType: req.auth?.kind === 'client' ? 'client' : 'user',
      action: 'update',
      entityType: 'user_mfa',
      entityId: userId,
      changes: change,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
      requestId: req.requestId,
    });
  }

  private async send(mail: OutgoingMail | null) {
    if (mail) await this.mail.send(mail);
  }

  @Get()
  async status(@Req() req: Request): Promise<MfaStatus> {
    const { userId, orgId } = this.claims(req);
    return this.db.asSystem(async () => {
      const ctx = await this.context(userId, orgId);
      const s = await this.mfa.status(userId);
      return { enabled: s.enabled, confirmedAt: s.confirmedAt?.toISOString() ?? null, recoveryCodesLeft: s.recoveryCodesLeft, required: ctx.required };
    });
  }

  @Throttle(THROTTLE)
  @Post('enroll')
  @HttpCode(HttpStatus.OK)
  async enroll(@Req() req: Request): Promise<MfaEnrollment> {
    const { userId, orgId } = this.claims(req);
    const enrollment = await this.db.asSystem(async () => {
      const ctx = await this.context(userId, orgId);
      return this.mfa.startEnrollment(userId, ctx.email, ctx.orgName);
    });
    if (!enrollment) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Tu cuenta ya tiene el segundo factor activo.');
    return enrollment;
  }

  @Throttle(THROTTLE)
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  async confirm(@Req() req: Request, @Body(new ZodBody(mfaCodeInputSchema)) body: MfaCodeInput): Promise<MfaRecoveryCodes> {
    const { userId, orgId } = this.claims(req);
    const out = await this.db.asSystem(async () => {
      const ctx = await this.context(userId, orgId);
      const codes = await this.mfa.confirmEnrollment(userId, body.code);
      if (!codes) return null;
      await this.record(req, orgId, userId, { enabled: [false, true] });
      return { codes, mail: this.auth.mfaMail(ctx.email, ctx.orgName, 'enabled') };
    });
    if (!out) throw badCode();
    await this.send(out.mail);
    return { recoveryCodes: out.codes };
  }

  /** Códigos de recuperación nuevos; pide un código de la app. */
  @Throttle(THROTTLE)
  @Post('recovery-codes')
  @HttpCode(HttpStatus.OK)
  async recoveryCodes(@Req() req: Request, @Body(new ZodBody(mfaCodeInputSchema)) body: MfaCodeInput): Promise<MfaRecoveryCodes> {
    const { userId, orgId } = this.claims(req);
    const out = await this.db.asSystem(async () => {
      const ctx = await this.context(userId, orgId);
      const method = await this.mfa.verify(userId, body.code);
      if (!method) {
        await this.users.recordFailedLogin(userId, this.env.LOGIN_MAX_FAILED_ATTEMPTS, this.env.LOGIN_LOCK_MINUTES);
        return null;
      }
      const codes = await this.mfa.regenerateRecoveryCodes(userId);
      await this.record(req, orgId, userId, { recoveryCodes: 'regenerated' });
      return { codes, mail: this.auth.mfaMail(ctx.email, ctx.orgName, 'codes') };
    });
    if (!out) throw badCode();
    await this.send(out.mail);
    return { recoveryCodes: out.codes };
  }

  /** Quitarlo pide la contraseña y un código; no se puede si la organización lo exige. */
  @Throttle(THROTTLE)
  @Post('disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  async disable(@Req() req: Request, @Body(new ZodBody(mfaDisableSchema)) body: MfaDisableInput): Promise<void> {
    const { userId, orgId } = this.claims(req);
    const out = await this.db.asSystem(async () => {
      const ctx = await this.context(userId, orgId);
      if (ctx.required) return { error: 'required' as const };
      const creds = await this.users.findCredentialsById(userId);
      const passwordOk = await this.passwords.verify(creds?.passwordHash ?? null, body.password);
      const method = passwordOk ? await this.mfa.verify(userId, body.code) : null;
      if (!passwordOk || !method) {
        await this.users.recordFailedLogin(userId, this.env.LOGIN_MAX_FAILED_ATTEMPTS, this.env.LOGIN_LOCK_MINUTES);
        return { error: passwordOk ? ('code' as const) : ('password' as const) };
      }
      await this.mfa.disable(userId);
      await this.record(req, orgId, userId, { enabled: [true, false] });
      return { mail: this.auth.mfaMail(ctx.email, ctx.orgName, 'disabled') };
    });
    if ('error' in out) {
      if (out.error === 'required') {
        throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Tu organización exige el segundo factor al equipo, así que no se puede desactivar.');
      }
      if (out.error === 'password') {
        throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La contraseña no coincide.', { password: 'La contraseña no coincide.' });
      }
      throw badCode();
    }
    await this.send(out.mail);
  }
}
