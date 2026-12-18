import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ERROR_CODES, InvitationInfo, InviteMemberInput } from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { MailService, OutgoingMail } from '../mail/mail.service';
import { layout } from '../mail/templates';
import { OrganizationsService } from '../platform/organizations.service';
import { MfaService } from './mfa.service';
import { AuthTokensService } from './auth-tokens.service';
import { AuthService, IssuedSession, RequestMeta } from './auth.service';
import { PasswordService } from './password.service';
import { SessionsService } from './sessions.service';
import { UsersService } from './users.service';

const INVITATION_DAYS = 7;

type InvitationPayload = { kind: 'member'; membershipId: string } | { kind: 'client'; clientId: string };

function payloadOf(raw: Record<string, unknown>): InvitationPayload | null {
  if (raw.kind === 'member' && typeof raw.membershipId === 'string') return { kind: 'member', membershipId: raw.membershipId };
  if (raw.kind === 'client' && typeof raw.clientId === 'string') return { kind: 'client', clientId: raw.clientId };
  return null;
}

const invalidInvitation = () =>
  new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.INVALID_TOKEN, 'La invitación no sirve o ya venció. Pedí que te la envíen de nuevo.');

/**
 * Invitaciones al equipo y al portal del cliente. Crear la cuenta y el token
 * toca tablas que solo ve el rol de sistema, así que la escritura corre en una
 * transacción de sistema aparte, con la organización fijada. Quien llama ya
 * pasó la revisión de permisos en la transacción de la petición.
 */
@Injectable()
export class InvitationsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly authTokens: AuthTokensService,
    private readonly iam: IamService,
    private readonly clients: ClientsService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly auth: AuthService,
    private readonly mfa: MfaService,
  ) {}

  private acceptUrl(slug: string, token: string): string {
    return `${this.env.WEB_URL_TEMPLATE.replace('{slug}', slug)}/aceptar-invitacion?token=${encodeURIComponent(token)}`;
  }

  private async orgName(orgId: string): Promise<{ slug: string; name: string }> {
    const org = await this.organizations.getAccessInfo(orgId);
    if (!org) throw ApiError.notFound();
    const branding = await this.organizations.getBranding(orgId);
    return { slug: org.slug, name: branding?.displayName ?? org.name };
  }

  /** Invita a una persona al equipo. Si ya tiene una invitación pendiente, la reenvía. */
  async inviteMember(actor: Actor, input: InviteMemberInput): Promise<{ membershipId: string }> {
    const result = await this.db.asSystem(
      async () => {
        const role = await this.iam.findRole(actor.orgId, input.roleId);
        if (!role) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', { roleId: 'Ese rol no existe.' });
        if (role.key === 'owner' && actor.roleKey !== 'owner') throw ApiError.forbidden('Solo la persona dueña puede invitar a otra persona dueña.');

        const account = await this.users.findAccountByEmail(input.email);
        if (account?.status === 'disabled') throw ApiError.forbidden('Esa cuenta está desactivada en la plataforma.');
        const userId = account?.id ?? (await this.users.create({ email: input.email, firstName: input.firstName, lastName: input.lastName }));

        let membershipId: string;
        const existing = await this.iam.findMembershipByUser(actor.orgId, userId);
        if (existing?.status === 'active') {
          throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esa persona ya es parte del equipo.', { email: 'Ya es parte del equipo.' });
        }
        if (existing?.status === 'disabled') {
          throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esa persona está desactivada en el equipo. Reactivala desde la lista.', { email: 'Está desactivada en el equipo.' });
        }
        if (existing) {
          membershipId = existing.id;
          await this.iam.updateMembership(actor.orgId, existing.id, {
            roleId: role.id,
            specialtyCode: input.specialtyCode ?? null,
            professionalTitle: input.professionalTitle ?? null,
          });
        } else {
          membershipId = await this.iam.addMember({
            orgId: actor.orgId,
            userId,
            roleKey: role.key,
            status: 'invited',
            specialtyCode: input.specialtyCode ?? null,
            professionalTitle: input.professionalTitle ?? null,
            invitedBy: actor.userId,
          });
        }
        const mail = await this.memberInvitationMail(actor.orgId, userId, membershipId, input.email, input.firstName, role.name);
        return { membershipId, mail };
      },
      { orgId: actor.orgId, userId: actor.userId },
    );
    await this.mail.send(result.mail);
    return { membershipId: result.membershipId };
  }

  /**
   * Invita a la persona dueña de una organización que montó el proveedor
   * (D140). Si ya tiene la invitación pendiente, la reenvía. Corre en la
   * transacción de sistema de quien llama; devuelve el correo para mandarlo
   * después de confirmar la transacción.
   */
  async ownerInvitation(orgId: string, person: { email: string; firstName: string; lastName: string }): Promise<{ membershipId: string; mail: OutgoingMail }> {
    const account = await this.users.findAccountByEmail(person.email);
    if (account?.status === 'disabled') throw new Error('Esa cuenta está desactivada en la plataforma.');
    const userId = account?.id ?? (await this.users.create({ email: person.email, firstName: person.firstName, lastName: person.lastName }));
    const existing = await this.iam.findMembershipByUser(orgId, userId);
    if (existing && existing.status !== 'invited') throw new Error('Esa persona ya es parte del equipo de esta organización.');
    const membershipId = existing?.id ?? (await this.iam.addMember({ orgId, userId, roleKey: 'owner', status: 'invited' }));
    const mail = await this.memberInvitationMail(orgId, userId, membershipId, person.email, account?.firstName ?? person.firstName, 'Dueño', true);
    return { membershipId, mail };
  }

  /** Reenvía la invitación de un miembro que todavía no la aceptó. */
  async resendMemberInvitation(actor: Actor, membershipId: string): Promise<void> {
    const mail = await this.db.asSystem(
      async () => {
        const m = await this.iam.findMembership(actor.orgId, membershipId);
        if (!m) throw ApiError.notFound('No encontramos a esa persona en el equipo.');
        if (m.status !== 'invited') throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esa persona ya aceptó la invitación.');
        const account = await this.users.findAccountById(m.userId);
        if (!account) throw ApiError.notFound();
        return this.memberInvitationMail(actor.orgId, m.userId, m.id, account.email, account.firstName, m.roleName);
      },
      { orgId: actor.orgId, userId: actor.userId },
    );
    await this.mail.send(mail);
  }

  private async memberInvitationMail(
    orgId: string,
    userId: string,
    membershipId: string,
    email: string,
    firstName: string,
    roleName: string,
    newOrganization = false,
  ): Promise<OutgoingMail> {
    const org = await this.orgName(orgId);
    const token = await this.authTokens.issue({
      userId,
      orgId,
      purpose: 'invitation',
      ttlMinutes: INVITATION_DAYS * 24 * 60,
      payload: { kind: 'member', membershipId },
    });
    const url = this.acceptUrl(org.slug, token);
    if (newOrganization) {
      const home = this.env.WEB_URL_TEMPLATE.replace('{slug}', org.slug);
      return {
        to: email,
        subject: `${org.name} ya tiene su espacio`,
        ...layout({
          orgName: org.name,
          title: `Hola, ${firstName}`,
          paragraphs: [
            `El espacio de ${org.name} ya está listo en ${home}. Por ahí entran tu equipo y tus clientes.`,
            `Elegí tu contraseña con el botón de abajo para entrar como dueño. El enlace vence en ${INVITATION_DAYS} días.`,
          ],
          action: { label: 'Elegir mi contraseña', url },
        }),
      };
    }
    return {
      to: email,
      subject: `Te invitaron al equipo de ${org.name}`,
      ...layout({
        orgName: org.name,
        title: `Hola, ${firstName}`,
        paragraphs: [
          `Te invitaron a unirte al equipo de ${org.name} con el rol de ${roleName}.`,
          `Aceptá la invitación con el botón de abajo. El enlace vence en ${INVITATION_DAYS} días.`,
        ],
        action: { label: 'Aceptar la invitación', url },
      }),
    };
  }

  /**
   * Invita a un cliente a su portal. Usa el correo del expediente. Quien llama
   * ya verificó que el actor puede ver y editar a ese cliente.
   */
  async inviteClient(actor: Actor, clientId: string): Promise<void> {
    const mail = await this.db.asSystem(
      async () => {
        const client = await this.clients.findForInvitation(actor.orgId, clientId);
        if (!client) throw ApiError.notFound('No encontramos ese cliente.');
        if (!client.email) {
          throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Agregá el correo del cliente antes de invitarlo.', { email: 'Falta el correo.' });
        }
        if (client.userId) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este cliente ya tiene acceso a su portal.');

        const account = await this.users.findAccountByEmail(client.email);
        if (account?.status === 'disabled') throw ApiError.forbidden('Esa cuenta está desactivada en la plataforma.');
        const userId = account?.id ?? (await this.users.create({ email: client.email, firstName: client.firstName, lastName: client.lastName }));
        if (await this.clients.findPortalClient(userId, actor.orgId)) {
          throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ese correo ya tiene acceso al portal con otro expediente de esta organización.');
        }

        const org = await this.orgName(actor.orgId);
        const token = await this.authTokens.issue({
          userId,
          orgId: actor.orgId,
          purpose: 'invitation',
          ttlMinutes: INVITATION_DAYS * 24 * 60,
          payload: { kind: 'client', clientId },
        });
        const out: OutgoingMail = {
          to: client.email,
          subject: `Tu acceso a ${org.name}`,
          ...layout({
            orgName: org.name,
            title: `Hola, ${client.firstName}`,
            paragraphs: [
              `${org.name} te dio acceso a tu portal: ahí vas a ver tu plan y registrar tu día.`,
              `Activá tu acceso con el botón de abajo. El enlace vence en ${INVITATION_DAYS} días.`,
            ],
            action: { label: 'Activar mi acceso', url: this.acceptUrl(org.slug, token) },
          }),
        };
        return out;
      },
      { orgId: actor.orgId, userId: actor.userId },
    );
    await this.mail.send(mail);
  }

  /** Datos de la invitación para mostrarlos antes de aceptarla. */
  async peek(token: string, hostname: string): Promise<InvitationInfo> {
    return this.db.asSystem(async () => {
      const org = await this.organizations.resolveFromHost(hostname);
      const owner = await this.authTokens.peek(token, 'invitation');
      const payload = owner ? payloadOf(owner.payload) : null;
      if (!org || !owner || !payload || owner.orgId !== org.id) throw invalidInvitation();
      const account = await this.users.findAccountById(owner.userId);
      if (!account) throw invalidInvitation();
      return {
        kind: payload.kind,
        organizationName: org.branding.displayName ?? org.name,
        email: account.email,
        firstName: account.firstName,
        needsPassword: !account.hasPassword || !account.emailVerified,
      };
    });
  }

  /**
   * Acepta la invitación. Si la cuenta no tiene contraseña, o nunca confirmó
   * su correo, se exige una contraseña nueva (el enlace prueba que la persona
   * controla el correo) y se cierran otras sesiones; en ese caso queda con la
   * sesión iniciada. Si la cuenta ya tenía contraseña confirmada, solo se
   * activa el acceso y la persona ingresa con su contraseña de siempre.
   */
  async accept(token: string, password: string | undefined, meta: RequestMeta): Promise<{ session: IssuedSession | null }> {
    const passwordHash = password ? await this.passwords.hash(password) : null;
    return this.db.asSystem(async () => {
      const org = await this.organizations.resolveFromHost(meta.hostname);
      const peeked = await this.authTokens.peek(token, 'invitation');
      if (!org || !peeked || peeked.orgId !== org.id || !payloadOf(peeked.payload)) throw invalidInvitation();
      const account = await this.users.findAccountById(peeked.userId);
      if (!account || account.status === 'disabled') throw invalidInvitation();
      const needsPassword = !account.hasPassword || !account.emailVerified;
      if (needsPassword && !passwordHash) {
        throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Elegí una contraseña para activar tu cuenta.', { password: 'Elegí una contraseña.' });
      }

      const owner = await this.authTokens.consume(token, 'invitation');
      const payload = owner ? payloadOf(owner.payload) : null;
      if (!owner || !payload) throw invalidInvitation();

      if (payload.kind === 'member') {
        const activated = await this.iam.activateInvitedMembership(org.id, payload.membershipId, owner.userId);
        if (!activated) throw invalidInvitation();
      } else {
        const linked = await this.clients.linkPortalUser(org.id, payload.clientId, owner.userId);
        if (!linked) throw invalidInvitation();
      }

      await this.audit.record({
        organizationId: org.id,
        actorUserId: owner.userId,
        actorType: payload.kind === 'client' ? 'client' : 'user',
        action: 'permission_change',
        entityType: payload.kind === 'client' ? 'client_portal_access' : 'membership',
        entityId: payload.kind === 'client' ? payload.clientId : payload.membershipId,
        clientId: payload.kind === 'client' ? payload.clientId : null,
        changes: { invitation: 'accepted' },
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });

      if (!needsPassword) {
        await this.users.markEmailVerified(owner.userId);
        return { session: null };
      }
      await this.users.setPassword(owner.userId, passwordHash!);
      await this.sessions.revokeAllForUser(owner.userId);
      // Con segundo factor activo no se abre sesión aquí: ingresa con la contraseña y el código.
      if (await this.mfa.isEnabled(owner.userId)) return { session: null };
      const session = await this.auth.issueForUser(owner.userId, org.id, payload.kind, meta);
      return { session };
    });
  }
}
