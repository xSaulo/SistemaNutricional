import { Inject, Injectable } from '@nestjs/common';
import { organizationAccess, slugSchema } from '@sn/shared';
import { z } from 'zod';
import { isUniqueViolation } from '../../common/http/db-errors';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { IamService } from '../iam/iam.service';
import { MailService } from '../mail/mail.service';
import { OrganizationsService } from '../platform/organizations.service';
import { InvitationsService } from './invitations.service';

export const provisionInputSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(2, 'Escribí el nombre de la organización.').max(120),
  owner: z.object({
    email: z.string().trim().toLowerCase().pipe(z.email({ error: 'El correo no es válido.' })),
    firstName: z.string().trim().min(1, 'Escribí el nombre de la persona dueña.').max(80),
    lastName: z.string().trim().min(1, 'Escribí los apellidos de la persona dueña.').max(120),
  }),
});
export type ProvisionInput = z.input<typeof provisionInputSchema>;

/**
 * Lo que hace el proveedor con las organizaciones (D140): montar una clínica
 * nueva con su dueña invitada, verlas todas, suspenderlas y reactivarlas. No
 * tiene rutas HTTP: lo usa la herramienta `plataforma` desde la consola del
 * servidor. Corre con el rol de sistema y deja cada cambio en la bitácora.
 */
@Injectable()
export class ProvisioningService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly iam: IamService,
    private readonly invitations: InvitationsService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  /**
   * Crea la organización activa, sin prueba ni plan (D139), con sus roles base,
   * e invita a la persona dueña por correo. Si la organización ya existe y la
   * dueña no aceptó todavía, reenvía la invitación.
   */
  async createOrganization(raw: ProvisionInput): Promise<{ orgId: string; slug: string; created: boolean; mailSent: boolean }> {
    const input = provisionInputSchema.parse(raw);
    const result = await this.db
      .asSystem(async () => {
        const existing = await this.organizations.findBySlug(input.slug);
        if (existing && existing.name !== input.name) throw new Error(`La dirección ${input.slug} ya es de ${existing.name}.`);
        // Una instalación independiente (opción B) tiene una sola organización.
        if (!existing && this.env.DEPLOYMENT_MODE === 'standalone' && (await this.organizations.listForProvider()).length > 0) {
          throw new Error('Esta instalación ya tiene su organización.');
        }
        const org = existing ?? (await this.organizations.createOrganization({ slug: input.slug, name: input.name }));
        if (!existing) {
          await this.iam.createBaseRoles(org.id);
          await this.audit.record({ organizationId: org.id, actorUserId: null, actorType: 'platform', action: 'insert', entityType: 'organization', entityId: org.id, changes: { source: 'provider' } });
        }
        const invitation = await this.invitations.ownerInvitation(org.id, input.owner);
        return { orgId: org.id, slug: org.slug, created: !existing, mail: invitation.mail };
      })
      .catch((err: unknown) => {
        if (isUniqueViolation(err, 'organizations_slug_key')) throw new Error(`La dirección ${input.slug} ya está en uso.`);
        throw err;
      });
    // La organización ya quedó guardada: si el correo falla, se reenvía corriendo lo mismo otra vez.
    const mailSent = await this.mail.send(result.mail).then(
      () => true,
      () => false,
    );
    return { orgId: result.orgId, slug: result.slug, created: result.created, mailSent };
  }

  list() {
    return this.db.asSystem(() => this.organizations.listForProvider());
  }

  /** Suspende (deja fuera a todos, sin borrar nada) o reactiva una organización. */
  async setSuspended(slug: string, suspended: boolean, reason?: string): Promise<void> {
    await this.db.asSystem(async () => {
      const org = await this.organizations.findBySlug(slug);
      if (!org) throw new Error(`No hay ninguna organización en la dirección ${slug}.`);
      if (suspended === (organizationAccess(org.status) === 'suspended')) return;
      await this.organizations.setSuspended(org.id, suspended, reason);
      await this.audit.record({
        organizationId: org.id,
        actorUserId: null,
        actorType: 'platform',
        action: 'update',
        entityType: 'organization',
        entityId: org.id,
        changes: { status: suspended ? 'suspended' : 'active', ...(suspended && reason ? { reason } : {}) },
      });
    });
  }
}
