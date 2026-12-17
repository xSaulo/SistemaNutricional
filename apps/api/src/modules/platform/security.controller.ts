import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { OrganizationSecurity, OrganizationSecurityInfo, organizationSecuritySchema } from '@sn/shared';
import type { Request } from 'express';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { IamService } from '../iam/iam.service';
import { OrganizationsService } from './organizations.service';

/** Ajustes → Seguridad: exigir el segundo factor al equipo (nunca a los clientes). */
@AllowKinds('member')
@Controller('organization/security')
export class SecurityController {
  constructor(
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly iam: IamService,
    private readonly audit: AuditService,
  ) {}

  private async info(orgId: string): Promise<OrganizationSecurityInfo> {
    const access = await this.db.asSystem(() => this.organizations.getAccessInfo(orgId));
    return { requireMemberMfa: !!access?.requireMemberMfa, membersWithoutMfa: await this.iam.countMembersWithoutMfa(orgId) };
  }

  @RequirePermission('organization.manage')
  @Get()
  get(@CurrentActor() actor: Actor): Promise<OrganizationSecurityInfo> {
    return this.info(actor.orgId);
  }

  @RequirePermission('organization.manage')
  @Put()
  async update(
    @CurrentActor() actor: Actor,
    @Req() req: Request,
    @Body(new ZodBody(organizationSecuritySchema)) body: OrganizationSecurity,
  ): Promise<OrganizationSecurityInfo> {
    const before = await this.info(actor.orgId);
    if (before.requireMemberMfa !== body.requireMemberMfa) {
      // sn_app no escribe organizations: el cambio va en una transacción de sistema.
      await this.db.asSystem(() => this.organizations.setRequireMemberMfa(actor.orgId, body.requireMemberMfa));
      await this.audit.record({
        organizationId: actor.orgId,
        actorUserId: actor.userId,
        action: 'update',
        entityType: 'organization_security',
        entityId: actor.orgId,
        changes: { requireMemberMfa: [before.requireMemberMfa, body.requireMemberMfa] },
        ip: req.ip,
        userAgent: req.get('user-agent') ?? undefined,
        requestId: req.requestId,
      });
    }
    return this.info(actor.orgId);
  }
}
