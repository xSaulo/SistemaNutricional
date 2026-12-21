import { Inject, Injectable } from '@nestjs/common';
import { organizationAccess, Permission, SessionInfo, SessionKind } from '@sn/shared';
import { ENV, type Env } from '../../config/env';
import { ClientsService } from '../clients/clients.service';
import { IamService, ActiveMembership } from '../iam/iam.service';
import { OrganizationAccessInfo, OrganizationsService } from '../platform/organizations.service';
import { UsersService } from './users.service';

export type AccessDenial = 'user_inactive' | 'organization_missing' | 'suspended' | 'no_access';

export interface AccessGrant {
  organization: OrganizationAccessInfo;
  user: { id: string; email: string; firstName: string; lastName: string };
  membership: ActiveMembership | null;
  client: { clientId: string } | null;
  availableKinds: SessionKind[];
}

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
    // Una organización suspendida por el proveedor queda cerrada para todos (D139).
    if (organizationAccess(organization.status) !== 'ok') return 'suspended';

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

  toSessionInfo(grant: AccessGrant, kind: SessionKind): SessionInfo {
    const permissions: Permission[] = kind === 'member' ? (grant.membership?.permissions ?? []) : [];
    return {
      user: grant.user,
      organization: {
        id: grant.organization.id,
        slug: grant.organization.slug,
        name: grant.organization.name,
        status: grant.organization.status,
      },
      kind,
      availableKinds: grant.availableKinds,
      membership:
        kind === 'member' && grant.membership
          ? { id: grant.membership.membershipId, roleKey: grant.membership.roleKey, roleName: grant.membership.roleName }
          : null,
      client: kind === 'client' && grant.client ? { id: grant.client.clientId } : null,
      permissions,
      features: { ai: this.env.AI_PROVIDER !== 'off' },
    };
  }
}
