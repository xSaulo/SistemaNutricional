import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ERROR_CODES, MFA_RULES, type MfaChallenge, type MfaEnrollment, SessionInfo, SessionKind } from '@sn/shared';
import { TokenService } from '../../common/auth/token.service';
import { ApiError } from '../../common/http/api-error';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { MailService, OutgoingMail } from '../mail/mail.service';
import { layout } from '../mail/templates';
import { OrganizationsService } from '../platform/organizations.service';
import { AccessDenial, AccessGrant, AccessService } from './access.service';
import { AuthTokensService } from './auth-tokens.service';
import { MfaMethod, MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { SessionsService } from './sessions.service';
import { UsersService } from './users.service';

/**
 * La cuenta entera se bloquea con este múltiplo de los fallos que bloquean una
 * dirección (D170): solo un ataque desde muchas direcciones la deja fuera.
 */
const ACCOUNT_LOCK_FACTOR = 6;

export interface RequestMeta {
  hostname: string;
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

export interface IssuedSession {
  sessionId: string;
  info: SessionInfo;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

/** Ventana en que un token de renovación recién rotado se rechaza sin tratarlo como robado (dos pestañas a la vez). */
const ROTATION_GRACE_MS = 30_000;
const RESET_TOKEN_MINUTES = 60;

function denialError(denial: AccessDenial): ApiError {
  switch (denial) {
    case 'suspended':
      return new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.ORGANIZATION_SUSPENDED, 'El acceso a esta organización está suspendido. Escribinos para reactivarlo.');
    case 'user_inactive':
      return new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.ACCOUNT_DISABLED, 'Tu cuenta está desactivada.');
    case 'organization_missing':
      return new ApiError(HttpStatus.NOT_FOUND, ERROR_CODES.ORGANIZATION_NOT_FOUND, 'No encontramos una organización en esta dirección.');
    default:
      return new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.NO_ACCESS_TO_ORGANIZATION, 'Tu cuenta no tiene acceso a esta organización.');
  }
}

const invalidCredentials = () =>
  new ApiError(HttpStatus.UNAUTHORIZED, ERROR_CODES.INVALID_CREDENTIALS, 'El correo o la contraseña no coinciden.');

/**
 * Ingreso, renovación, salida, cambio de perfil y recuperación de contraseña.
 * Todo corre en transacciones de sistema (todavía no hay organización fijada).
 * Los errores que deben dejar rastro (intentos fallidos) se devuelven desde la
 * transacción y se lanzan después, para que el registro no se deshaga.
 */
@Injectable()
export class AuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly authTokens: AuthTokensService,
    private readonly access: AccessService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly mfa: MfaService,
  ) {}

  private async resolveOrg(hostname: string) {
    const org = await this.organizations.resolveFromHost(hostname);
    if (!org) throw denialError('organization_missing');
    return org;
  }

  private async issue(grant: AccessGrant, kind: SessionKind, meta: RequestMeta): Promise<IssuedSession> {
    const session = await this.sessions.create({
      userId: grant.user.id,
      orgId: grant.organization.id,
      kind,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });
    return this.sign(grant, kind, session.id, session.refreshToken, session.expiresAt);
  }

  private async sign(grant: AccessGrant, kind: SessionKind, sessionId: string, refreshToken: string, refreshExpiresAt: Date): Promise<IssuedSession> {
    const accessToken = await this.tokens.signAccess({
      userId: grant.user.id,
      orgId: grant.organization.id,
      sessionId,
      kind,
      membershipId: kind === 'member' ? (grant.membership?.membershipId ?? null) : null,
      clientId: kind === 'client' ? (grant.client?.clientId ?? null) : null,
    });
    return { sessionId, info: this.access.toSessionInfo(grant, kind), accessToken, refreshToken, refreshExpiresAt };
  }

  /**
   * Abre una sesión para alguien que acaba de probar quién es por otro medio
   * (aceptar una invitación). Corre dentro de una transacción de sistema activa.
   */
  async issueForUser(userId: string, orgId: string, preferred: SessionKind, meta: RequestMeta): Promise<IssuedSession> {
    const grant = await this.access.evaluate(userId, orgId);
    if (typeof grant === 'string') throw denialError(grant);
    const kind = grant.availableKinds.includes(preferred) ? preferred : grant.availableKinds[0]!;
    await this.users.recordSuccessfulLogin(userId);
    const issued = await this.issue(grant, kind, meta);
    await this.audit.record({
      organizationId: orgId,
      actorUserId: userId,
      actorType: kind === 'client' ? 'client' : 'user',
      action: 'login',
      entityType: 'user',
      entityId: userId,
      clientId: grant.client?.clientId ?? null,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return issued;
  }

  async login(email: string, password: string, meta: RequestMeta): Promise<IssuedSession | MfaChallenge> {
    const outcome = await this.db.asSystem(async () => {
      const org = await this.resolveOrg(meta.hostname);
      const creds = await this.users.findCredentialsByEmail(email);
      const auditBase = { organizationId: org.id, ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId };

      const ok = await this.passwords.verify(creds?.passwordHash ?? null, password);
      // Los fallos se cuentan por cuenta y dirección (D170): quien prueba contraseñas queda
      // fuera desde su dirección y la persona sigue entrando desde la suya. La cuenta entera
      // se bloquea solo con muchos fallos desde varias direcciones.
      const ip = meta.ip ?? 'sin-direccion';
      const lockedUntil = creds
        ? [creds.lockedUntil && creds.lockedUntil.getTime() > Date.now() ? creds.lockedUntil : null, await this.users.lockedFrom(creds.id, ip)]
            .filter((d): d is Date => !!d)
            .sort((a, b) => b.getTime() - a.getTime())[0]
        : undefined;
      // Con la cuenta bloqueada, el aviso de bloqueo sale solo con la contraseña correcta.
      // Con una equivocada la respuesta es la misma que para un correo que no existe,
      // así no se puede averiguar qué cuentas hay probando correos.
      if (creds && lockedUntil) {
        await this.audit.record({ ...auditBase, actorUserId: creds.id, action: 'login_failed', entityType: 'user', entityId: creds.id, changes: { reason: 'locked' } });
        return ok ? { error: 'locked' as const, until: lockedUntil } : { error: 'invalid' as const };
      }
      if (!creds || !ok) {
        if (creds) {
          await this.users.recordFailedLoginFrom(creds.id, ip, this.env.LOGIN_MAX_FAILED_ATTEMPTS, this.env.LOGIN_LOCK_MINUTES);
          await this.users.recordFailedLogin(creds.id, this.env.LOGIN_MAX_FAILED_ATTEMPTS * ACCOUNT_LOCK_FACTOR, this.env.LOGIN_LOCK_MINUTES);
        }
        // Sin correo en la bitácora: es un dato personal y puede ser de alguien que no es cliente.
        await this.audit.record({ ...auditBase, actorUserId: creds?.id ?? null, action: 'login_failed', entityType: 'user', entityId: creds?.id ?? null, changes: { reason: 'bad_credentials' } });
        return { error: 'invalid' as const };
      }
      // La contraseña es correcta: se olvidan los fallos desde esta dirección.
      await this.users.clearFailuresFrom(creds.id, ip);
      if (creds.status === 'disabled') return { error: 'denied' as const, denial: 'user_inactive' as AccessDenial };

      const grant = await this.access.evaluate(creds.id, org.id);
      if (typeof grant === 'string') {
        await this.users.recordSuccessfulLogin(creds.id);
        await this.audit.record({ ...auditBase, actorUserId: creds.id, action: 'login_failed', entityType: 'user', entityId: creds.id, changes: { reason: grant } });
        return { error: 'denied' as const, denial: grant };
      }
      // Segundo paso: el código de la app, o configurarla si la organización lo exige al equipo (D103, D104).
      const stage = creds.mfaEnabled ? 'verify' : grant.membership && org.requireMemberMfa ? 'setup' : null;
      if (stage) {
        const challenge = await this.authTokens.issue({ userId: creds.id, orgId: org.id, purpose: 'mfa_challenge', ttlMinutes: MFA_RULES.challengeMinutes, payload: { stage } });
        return { challenge: { mfa: stage, challenge } satisfies MfaChallenge };
      }
      await this.users.recordSuccessfulLogin(creds.id);
      const kind: SessionKind = grant.availableKinds[0]!;
      const issued = await this.issue(grant, kind, meta);
      await this.audit.record({
        ...auditBase,
        actorUserId: creds.id,
        actorType: kind === 'client' ? 'client' : 'user',
        action: 'login',
        entityType: 'user',
        entityId: creds.id,
        clientId: grant.client?.clientId ?? null,
      });
      return { issued };
    });

    if (outcome.issued) return outcome.issued;
    if (outcome.challenge) return outcome.challenge;
    if (outcome.error === 'locked') {
      const minutes = Math.max(1, Math.ceil((outcome.until.getTime() - Date.now()) / 60_000));
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        ERROR_CODES.ACCOUNT_LOCKED,
        `Tu cuenta quedó bloqueada por varios intentos fallidos. Probá de nuevo en ${minutes} min o restablecé tu contraseña.`,
      );
    }
    if (outcome.error === 'denied') throw denialError(outcome.denial);
    throw invalidCredentials();
  }

  async refresh(refreshToken: string | undefined, meta: RequestMeta): Promise<IssuedSession> {
    if (!refreshToken) throw ApiError.unauthenticated();
    const outcome = await this.db.asSystem(async () => {
      const session = await this.sessions.findByRefreshToken(refreshToken);
      if (!session || !session.organizationId) return { error: 'invalid' as const };
      if (session.revokedAt) {
        const recentlyRotated = session.replacedBy && Date.now() - session.revokedAt.getTime() < ROTATION_GRACE_MS;
        if (session.replacedBy && !recentlyRotated) {
          // Un token ya rotado volvió a usarse: puede ser robado. Se cierran todas las sesiones.
          await this.sessions.revokeAllForUser(session.userId);
          await this.audit.record({
            organizationId: session.organizationId,
            actorUserId: session.userId,
            action: 'login_failed',
            entityType: 'user_session',
            entityId: session.id,
            changes: { reason: 'refresh_token_reuse' },
            ip: meta.ip,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          });
        }
        return { error: 'invalid' as const };
      }
      if (session.expiresAt.getTime() <= Date.now()) return { error: 'invalid' as const };

      const org = await this.organizations.resolveFromHost(meta.hostname);
      if (!org || org.id !== session.organizationId) return { error: 'invalid' as const };

      const grant = await this.access.evaluate(session.userId, session.organizationId);
      if (typeof grant === 'string') {
        await this.sessions.revoke(session.id);
        return { error: 'denied' as const, denial: grant };
      }
      // Si la organización empezó a exigir el segundo factor, quien no lo tiene vuelve a ingresar y lo configura.
      if (grant.membership && grant.organization.requireMemberMfa && !(await this.mfa.isEnabled(session.userId))) {
        await this.sessions.revoke(session.id);
        return { error: 'invalid' as const };
      }
      const kind = grant.availableKinds.includes(session.sessionKind) ? session.sessionKind : grant.availableKinds[0]!;
      const issued = await this.issue(grant, kind, meta);
      await this.sessions.markReplaced(session.id, issued.sessionId);
      return { issued };
    });
    if (outcome.issued) return outcome.issued;
    if (outcome.error === 'denied') throw denialError(outcome.denial);
    throw ApiError.unauthenticated();
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.db.asSystem(async () => {
      const session = await this.sessions.findByRefreshToken(refreshToken);
      if (session) await this.sessions.revoke(session.id);
    });
  }

  /** Cambia entre perfil de profesional y de cliente cuando la persona tiene ambos. */
  async switchKind(claims: { userId: string; orgId: string; sessionId: string }, kind: SessionKind): Promise<Pick<IssuedSession, 'info' | 'accessToken'>> {
    return this.db.asSystem(async () => {
      const grant = await this.access.evaluate(claims.userId, claims.orgId);
      if (typeof grant === 'string') throw denialError(grant);
      if (!grant.availableKinds.includes(kind)) throw ApiError.forbidden('No tenés ese perfil en esta organización.');
      await this.sessions.setKind(claims.sessionId, kind);
      const accessToken = await this.tokens.signAccess({
        userId: claims.userId,
        orgId: claims.orgId,
        sessionId: claims.sessionId,
        kind,
        membershipId: kind === 'member' ? (grant.membership?.membershipId ?? null) : null,
        clientId: kind === 'client' ? (grant.client?.clientId ?? null) : null,
      });
      return { info: this.access.toSessionInfo(grant, kind), accessToken };
    });
  }

  /** Lee el paso intermedio de ingresar; tiene que ser de esta organización y de la etapa pedida. */
  private async challengeOwner(challenge: string, stage: 'verify' | 'setup', orgId: string) {
    const owner = await this.authTokens.peek(challenge, 'mfa_challenge');
    if (!owner || owner.orgId !== orgId || owner.payload.stage !== stage) return null;
    return owner;
  }

  /**
   * Revisa el código y, si sirve, abre la sesión. Un código equivocado cuenta
   * como intento fallido de la cuenta (y la bloquea al llegar al máximo).
   */
  private async secondStep<T>(
    challenge: string,
    stage: 'verify' | 'setup',
    meta: RequestMeta,
    check: (userId: string) => Promise<{ method: MfaMethod; extra: T } | null>,
  ): Promise<{ issued: IssuedSession; extra: T; method: MfaMethod; email: string; orgName: string }> {
    const outcome = await this.db.asSystem(async () => {
      const org = await this.resolveOrg(meta.hostname);
      const owner = await this.challengeOwner(challenge, stage, org.id);
      if (!owner) return { error: 'expired' as const };
      const creds = await this.users.findCredentialsById(owner.userId);
      if (!creds) return { error: 'expired' as const };
      const auditBase = { organizationId: org.id, actorUserId: creds.id, entityType: 'user', entityId: creds.id, ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId };
      if (creds.lockedUntil && creds.lockedUntil.getTime() > Date.now()) {
        await this.authTokens.consume(challenge, 'mfa_challenge');
        return { error: 'locked' as const, until: creds.lockedUntil };
      }
      if (creds.status === 'disabled') return { error: 'denied' as const, denial: 'user_inactive' as AccessDenial };
      const ok = await check(creds.id);
      if (!ok) {
        const locked = await this.users.recordFailedLogin(creds.id, this.env.LOGIN_MAX_FAILED_ATTEMPTS, this.env.LOGIN_LOCK_MINUTES);
        if (locked) await this.authTokens.consume(challenge, 'mfa_challenge');
        await this.audit.record({ ...auditBase, action: 'login_failed', changes: { reason: 'bad_mfa_code' } });
        return { error: 'bad_code' as const };
      }
      await this.authTokens.consume(challenge, 'mfa_challenge');
      await this.users.recordSuccessfulLogin(creds.id);
      const grant = await this.access.evaluate(creds.id, org.id);
      if (typeof grant === 'string') return { error: 'denied' as const, denial: grant };
      const kind: SessionKind = grant.availableKinds[0]!;
      const issued = await this.issue(grant, kind, meta);
      await this.audit.record({
        ...auditBase,
        actorType: kind === 'client' ? 'client' : 'user',
        action: 'login',
        clientId: grant.client?.clientId ?? null,
        changes: { mfa: ok.method },
      });
      return { issued, extra: ok.extra, method: ok.method, email: creds.email, orgName: org.branding.displayName ?? org.name };
    });
    if ('issued' in outcome && outcome.issued) return outcome as { issued: IssuedSession; extra: T; method: MfaMethod; email: string; orgName: string };
    if (outcome.error === 'locked') {
      const minutes = Math.max(1, Math.ceil((outcome.until.getTime() - Date.now()) / 60_000));
      throw new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.ACCOUNT_LOCKED, `Tu cuenta quedó bloqueada por varios intentos fallidos. Probá de nuevo en ${minutes} min.`);
    }
    if (outcome.error === 'denied') throw denialError(outcome.denial);
    if (outcome.error === 'bad_code') {
      throw new ApiError(HttpStatus.UNAUTHORIZED, ERROR_CODES.INVALID_CREDENTIALS, 'El código no coincide. Revisá que la hora del teléfono esté al día y probá con el código nuevo.', {
        code: 'El código no coincide.',
      });
    }
    throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.INVALID_TOKEN, 'Pasó demasiado tiempo. Ingresá de nuevo con tu correo y contraseña.');
  }

  /** Segundo paso de ingresar: el código de la app o uno de recuperación. */
  async verifyMfa(challenge: string, code: string, meta: RequestMeta): Promise<IssuedSession> {
    const done = await this.secondStep(challenge, 'verify', meta, async (userId) => {
      const method = await this.mfa.verify(userId, code);
      return method ? { method, extra: null } : null;
    });
    if (done.method === 'recovery') await this.mail.send(this.mfaMail(done.email, done.orgName, 'recovery'));
    return done.issued;
  }

  /** La organización lo exige: arranca la configuración desde el paso intermedio de ingresar. */
  async startMfaSetup(challenge: string, meta: RequestMeta): Promise<MfaEnrollment> {
    const enrollment = await this.db.asSystem(async () => {
      const org = await this.resolveOrg(meta.hostname);
      const owner = await this.challengeOwner(challenge, 'setup', org.id);
      if (!owner) return null;
      const account = await this.users.findAccountById(owner.userId);
      if (!account) return null;
      return this.mfa.startEnrollment(owner.userId, account.email, org.branding.displayName ?? org.name);
    });
    if (!enrollment) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.INVALID_TOKEN, 'Pasó demasiado tiempo. Ingresá de nuevo con tu correo y contraseña.');
    return enrollment;
  }

  /** Confirma la app con un código, abre la sesión y entrega los códigos de recuperación. */
  async confirmMfaSetup(challenge: string, code: string, meta: RequestMeta): Promise<{ issued: IssuedSession; recoveryCodes: string[] }> {
    const done = await this.secondStep(challenge, 'setup', meta, async (userId) => {
      const codes = await this.mfa.confirmEnrollment(userId, code);
      return codes ? { method: 'totp' as const, extra: codes } : null;
    });
    await this.mail.send(this.mfaMail(done.email, done.orgName, 'enabled'));
    return { issued: done.issued, recoveryCodes: done.extra };
  }

  /** Aviso a la persona cuando cambia algo de su segundo factor, por si no fue ella. */
  mfaMail(to: string, orgName: string, what: 'enabled' | 'disabled' | 'recovery' | 'codes'): OutgoingMail {
    const texts = {
      enabled: ['Activaste el segundo factor', 'Desde ahora, además de la contraseña, al ingresar te vamos a pedir el código de tu app autenticadora.'],
      disabled: ['Desactivaste el segundo factor', 'Tu cuenta ya no pide el código de la app al ingresar.'],
      recovery: ['Ingresaste con un código de recuperación', 'Ese código ya no sirve. Si perdiste el teléfono, configurá la app de nuevo en «Mi cuenta».'],
      codes: ['Pediste códigos de recuperación nuevos', 'Los códigos anteriores dejaron de servir.'],
    } as const;
    const [title, body] = texts[what];
    const content = layout({ orgName, title, paragraphs: [body, 'Si no fuiste vos, cambiá tu contraseña y escribile al administrador de tu organización.'] });
    return { to, subject: title, ...content };
  }

  /**
   * Envía el enlace para restablecer la contraseña si la cuenta tiene acceso a
   * esta organización. Responde igual exista o no la cuenta.
   */
  async forgotPassword(email: string, meta: RequestMeta): Promise<void> {
    const mail = await this.db.asSystem(async (): Promise<OutgoingMail | null> => {
      const org = await this.resolveOrg(meta.hostname);
      const userId = await this.users.findIdByEmail(email);
      if (!userId) return null;
      const grant = await this.access.evaluate(userId, org.id);
      if (typeof grant === 'string' && grant !== 'suspended') return null;
      const token = await this.authTokens.issue({ userId, orgId: org.id, purpose: 'password_reset', ttlMinutes: RESET_TOKEN_MINUTES });
      const url = `${this.env.WEB_URL_TEMPLATE.replace('{slug}', org.slug)}/restablecer?token=${encodeURIComponent(token)}`;
      const content = layout({
        orgName: org.branding.displayName ?? org.name,
        title: 'Restablecé tu contraseña',
        paragraphs: [
          'Recibimos una solicitud para cambiar la contraseña de tu cuenta.',
          `El enlace sirve una sola vez y vence en ${RESET_TOKEN_MINUTES} minutos. Si no lo pediste, podés ignorar este correo.`,
        ],
        action: { label: 'Elegir una contraseña nueva', url },
      });
      return { to: email, subject: 'Restablecé tu contraseña', ...content };
    });
    // Sin esperar el envío: si se esperara, la demora diría qué correos tienen cuenta.
    // Si falla, MailService ya lo registra (sin destinatario ni contenido).
    if (mail) void this.mail.send(mail).catch(() => undefined);
  }

  async resetPassword(token: string, password: string, meta: RequestMeta): Promise<void> {
    const passwordHash = await this.passwords.hash(password);
    const ok = await this.db.asSystem(async () => {
      const owner = await this.authTokens.consume(token, 'password_reset');
      if (!owner) return false;
      await this.users.setPassword(owner.userId, passwordHash);
      await this.sessions.revokeAllForUser(owner.userId);
      await this.audit.record({
        organizationId: owner.orgId,
        actorUserId: owner.userId,
        action: 'update',
        entityType: 'user_password',
        entityId: owner.userId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      return true;
    });
    if (!ok) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.INVALID_TOKEN, 'El enlace no sirve o ya venció. Pedí uno nuevo.');
    }
  }
}
