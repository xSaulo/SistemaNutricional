import { Inject, Injectable } from '@nestjs/common';
import { organizationAccess, Permission, SessionInfo, SessionKind } from '@sn/shared';
import { ENV, Env } from '../../config/env';
import { ClientsService } from '../clients/clients.service';
import { IamService, ActiveMembership } from '../iam/iam.service';
import { OrganizationAccessInfo, OrganizationsService } from '../platform/organizations.service';
import { UsersService } from './users.service';

export type AccessDenial = 'user_inactive' | 'organization_missing' | 'suspended' | 'trial_expired' | 'no_access';

export interface AccessGrant {
  organization: OrganizationAccessInfo;
  user: { id: string; email: string; firstName: string; lastName: string };
  membership: ActiveMembership | null;
  client: { clientId: string } | null;
  availableKinds: SessionKind[];
  /**
   * La prueba terminó o la organización se suspendió por falta de pago: quien
   * puede pagar entra, pero solo a «Plan y pagos» (D132).
   */
  restricted?: 'trial_expired' | 'suspended' | null;
}

/** Permiso que deja entrar a pagar a una organización detenida. */
const BILLING_PERMISSION: Permission = 'billing.manage';

/**
 * Decide con qué perfiles puede entrar una persona a una organización.
 * Se usa al ingresar, al renovar la sesión y en cada petición: así un miembro
 * desactivado o una organización suspendida pierden el acceso enseguida.
 */
@Injectable()
export class AccessService {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly iam: IamService,
    private readonly clients: ClientsService,
    private readonly users: UsersService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async evaluate(
    userId: string,
    orgId: string,
    hint?: { membershipId?: string | null; clientId?: string | null; only?: SessionKind },
  ): Promise<AccessGrant | AccessDenial> {
    const user = await this.users.getProfile(userId);
    if (!user || user.status === 'disabled') return 'user_inactive';
    const organization = await this.organizations.getAccessInfo(orgId);
    if (!organization) return 'organization_missing';
    const orgState = organizationAccess(organization.status, organization.trialEndsAt);
    if (orgState !== 'ok') return this.billingOnly(userId, user, organization, orgState, hint);

    const membership = hint?.only === 'client' ? null : await this.iam.findActiveMembership(userId, orgId);
    if (membership && hint?.membershipId && membership.membershipId !== hint.membershipId) return 'no_access';
    const client = hint?.only === 'member' ? null : await this.clients.findPortalClient(userId, orgId, hint?.clientId);

    const availableKinds: SessionKind[] = [];
    if (membership) availableKinds.push('member');
    if (client) availableKinds.push('client');
    if (!availableKinds.length) return 'no_access';
    return {
      organization,
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName },
      membership,
      client,
      availableKinds,
    };
  }

  /**
   * Organización detenida: si se detuvo por la prueba o por falta de pago, el
   * dueño (quien tiene billing.manage) entra a pagar. Los demás, y una
   * suspensión por otro motivo, quedan fuera como antes.
   */
  private async billingOnly(
    userId: string,
    user: { id: string; email: string; firstName: string; lastName: string },
    organization: OrganizationAccessInfo,
    orgState: 'suspended' | 'trial_expired',
    hint?: { membershipId?: string | null; only?: SessionKind },
  ): Promise<AccessGrant | AccessDenial> {
    if (this.env.DEPLOYMENT_MODE !== 'saas' || hint?.only === 'client') return orgState;
    if (orgState === 'suspended' && (organization.status !== 'suspended' || organization.suspensionReason !== 'non_payment')) return orgState;
    const membership = await this.iam.findActiveMembership(userId, organization.id);
    if (!membership || !membership.permissions.includes(BILLING_PERMISSION)) return orgState;
    if (hint?.membershipId && membership.membershipId !== hint.membershipId) return orgState;
    return {
      organization,
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName },
      membership,
      client: null,
      availableKinds: ['member'],
      restricted: orgState,
    };
  }

  toSessionInfo(grant: AccessGrant, kind: SessionKind): SessionInfo {
    let permissions: Permission[] = kind === 'member' ? (grant.membership?.permissions ?? []) : [];
    // En una instalación propia no hay mensualidades: la pantalla «Plan y pagos» no aparece (D132).
    if (this.env.DEPLOYMENT_MODE !== 'saas') permissions = permissions.filter((p) => p !== 'billing.manage');
    return {
      user: grant.user,
      organization: {
        id: grant.organization.id,
        slug: grant.organization.slug,
        name: grant.organization.name,
        status: grant.organization.status,
        trialEndsAt: grant.organization.trialEndsAt?.toISOString() ?? null,
        restricted: grant.restricted ?? null,
      },
      kind,
      availableKinds: grant.availableKinds,
      membership:
        kind === 'member' && grant.membership
          ? { id: grant.membership.membershipId, roleKey: grant.membership.roleKey, roleName: grant.membership.roleName }
          : null,
      client: kind === 'client' && grant.client ? { id: grant.client.clientId } : null,
      permissions,
    };
  }
}
