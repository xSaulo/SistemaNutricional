import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ERROR_CODES, PlatformInfo, RESERVED_SLUGS, SignupInput, SignupResult, SlugAvailability, slugSchema } from '@sn/shared';
import { ApiError } from '../../common/http/api-error';
import { isUniqueViolation } from '../../common/http/db-errors';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { organizations } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { IamService } from '../iam/iam.service';
import { MailService, OutgoingMail } from '../mail/mail.service';
import { layout } from '../mail/templates';
import { OrganizationsService } from '../platform/organizations.service';
import { AuthTokensService } from './auth-tokens.service';
import { RequestMeta } from './auth.service';
import { PasswordService } from './password.service';
import { UsersService } from './users.service';

const VERIFY_TOKEN_MINUTES = 7 * 24 * 60;

/**
 * Registro de una organización nueva desde la web: organización en prueba,
 * roles base y la persona que se registra como dueña. Corre en una
 * transacción de sistema (todavía no hay organización ni sesión).
 */
@Injectable()
export class SignupService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly iam: IamService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly authTokens: AuthTokensService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  loginUrl(slug: string): string {
    return this.env.WEB_URL_TEMPLATE.replace('{slug}', slug);
  }

  /**
   * Información de la plataforma para una dirección sin organización. En la
   * modalidad de alquiler el registro se abre solo en la dirección de la
   * plataforma; en una instalación independiente, mientras no exista la organización.
   */
  async platformInfo(hostname: string | undefined): Promise<PlatformInfo> {
    if (this.env.DEPLOYMENT_MODE === 'standalone') {
      const [any] = await this.db.asSystem((tx) => tx.select({ id: organizations.id }).from(organizations).limit(1));
      return { isPlatformHost: !any, signupOpen: !any };
    }
    const platformHost = new URL(this.env.PLATFORM_WEB_URL).hostname.toLowerCase();
    const isPlatformHost = (hostname ?? '').toLowerCase() === platformHost;
    return { isPlatformHost, signupOpen: isPlatformHost };
  }

  /** En una instalación independiente solo se registra la primera (y única) organización. */
  private async assertSignupOpen(): Promise<void> {
    if (this.env.DEPLOYMENT_MODE !== 'standalone') return;
    const [any] = await this.db.tx().select({ id: organizations.id }).from(organizations).limit(1);
    if (any) {
      throw new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.SIGNUP_CLOSED, 'Esta instalación ya tiene su organización. Pedile a la persona dueña que te invite.');
    }
  }

  async slugAvailability(rawSlug: string): Promise<SlugAvailability> {
    const parsed = slugSchema.safeParse(rawSlug);
    if (!parsed.success) {
      return { slug: rawSlug, available: false, reason: parsed.error.issues[0]?.message ?? 'La dirección no es válida.' };
    }
    const slug = parsed.data;
    const taken = await this.db.asSystem(async (tx) => {
      const [row] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
      return !!row;
    });
    return taken ? { slug, available: false, reason: 'Esa dirección ya está en uso.' } : { slug, available: true };
  }

  async signup(input: SignupInput, meta: RequestMeta): Promise<SignupResult> {
    if ((RESERVED_SLUGS as readonly string[]).includes(input.slug)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', { slug: 'Esa dirección está reservada.' });
    }
    // El hash se calcula fuera de la transacción: es lento a propósito.
    const newHash = await this.passwords.hash(input.password);

    const outcome = await this.db
      .asSystem(async () => {
      await this.assertSignupOpen();

      const account = await this.users.findAccountByEmail(input.email);
      let userId: string;
      let needsVerification = true;
      if (account) {
        // Una cuenta que ya existe solo se usa si quien se registra sabe su contraseña.
        // Si nunca eligió contraseña (invitación pendiente), no se le asigna una aquí:
        // quien tenga el correo debe aceptar la invitación o restablecerla.
        const creds = await this.users.findCredentialsByEmail(input.email);
        const ok = account.hasPassword && (await this.passwords.verify(creds?.passwordHash ?? null, input.password));
        if (!ok || account.status === 'disabled') {
          throw new ApiError(
            HttpStatus.CONFLICT,
            ERROR_CODES.CONFLICT,
            'Ese correo ya tiene una cuenta. Escribí la contraseña de esa cuenta, o restablecela desde la organización donde ya entrás.',
            { email: 'Ese correo ya tiene una cuenta.' },
          );
        }
        userId = account.id;
        needsVerification = !account.emailVerified;
      } else {
        userId = await this.users.create({ email: input.email, firstName: input.firstName, lastName: input.lastName, passwordHash: newHash });
      }

      const org = await this.organizations.createTrialOrganization({ slug: input.slug, name: input.organizationName, actorUserId: userId });
      await this.iam.createBaseRoles(org.id);
      await this.iam.addMember({ orgId: org.id, userId, roleKey: 'owner', status: 'active' });
      await this.audit.record({
        organizationId: org.id,
        actorUserId: userId,
        action: 'insert',
        entityType: 'organization',
        entityId: org.id,
        changes: { source: 'signup' },
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });

      const loginUrl = this.loginUrl(org.slug);
      const paragraphs = [
        `Tu organización ${org.name} ya está lista, con 15 días de prueba gratis.`,
        `Tu dirección de ingreso es ${loginUrl}. Guardala: tu equipo y tus clientes entran por ahí.`,
      ];
      let action: { label: string; url: string } = { label: 'Ingresar', url: `${loginUrl}/ingresar` };
      if (needsVerification) {
        const token = await this.authTokens.issue({ userId, orgId: org.id, purpose: 'email_verification', ttlMinutes: VERIFY_TOKEN_MINUTES });
        paragraphs.push('Confirmá tu correo con el botón de abajo. El enlace vence en 7 días.');
        action = { label: 'Confirmar mi correo', url: `${loginUrl}/verificar-correo?token=${encodeURIComponent(token)}` };
      }
      const mail: OutgoingMail = { to: input.email, subject: `Bienvenida a ${org.name}`, ...layout({ orgName: org.name, title: '¡Listo! Ya podés empezar', paragraphs, action }) };
      return { org, loginUrl, mail };
    })
      .catch((err: unknown) => {
        if (isUniqueViolation(err, 'organizations_slug_key')) {
          throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esa dirección ya está en uso.', { slug: 'Esa dirección ya está en uso.' });
        }
        if (isUniqueViolation(err, 'users_email_key')) {
          throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ese correo ya tiene una cuenta.', { email: 'Ese correo ya tiene una cuenta.' });
        }
        throw err;
      });

    await this.mail.send(outcome.mail).catch(() => undefined);
    return {
      organization: {
        id: outcome.org.id,
        slug: outcome.org.slug,
        name: outcome.org.name,
        trialEndsAt: outcome.org.trialEndsAt?.toISOString() ?? null,
      },
      loginUrl: outcome.loginUrl,
    };
  }

  /** Confirma el correo con el enlace del correo de bienvenida. */
  async verifyEmail(token: string): Promise<boolean> {
    return this.db.asSystem(async () => {
      const owner = await this.authTokens.consume(token, 'email_verification');
      if (!owner) return false;
      await this.users.markEmailVerified(owner.userId);
      return true;
    });
  }
}

