import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import {
  CareTeamAddInput,
  careTeamAddSchema,
  CareTeamMember,
  ClientCreateInput,
  clientCreateSchema,
  ClientDetail,
  ClientListQuery,
  clientListQuerySchema,
  ClientSummary,
  ClientUpdateInput,
  clientUpdateSchema,
  CustomFieldDefinition,
  customFieldEntitySchema,
  CustomFieldInput,
  customFieldInputSchema,
  CustomFieldUpdate,
  customFieldUpdateSchema,
  Page,
} from '@sn/shared';
import type { Request } from 'express';
import { CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ClientsService } from './clients.service';
import { CustomFieldsService } from './custom-fields.service';

const uuid = new ParseUUIDPipe();

@Controller()
export class ClientsController {
  constructor(
    private readonly clients: ClientsService,
    private readonly customFields: CustomFieldsService,
  ) {}

  @RequirePermission('clients.read')
  @Get('clients')
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(clientListQuerySchema)) query: ClientListQuery): Promise<Page<ClientSummary>> {
    return this.clients.list(actor, query);
  }

  @RequirePermission('clients.write')
  @Post('clients')
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(clientCreateSchema)) body: ClientCreateInput): Promise<ClientDetail> {
    return this.clients.create(actor, body);
  }

  @RequirePermission('clients.read')
  @Get('clients/:id')
  get(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Req() req: Request): Promise<ClientDetail> {
    return this.clients.get(actor, id, { ip: req.ip, userAgent: req.get('user-agent') ?? undefined, requestId: req.requestId });
  }

  @RequirePermission('clients.write')
  @Patch('clients/:id')
  update(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(clientUpdateSchema)) body: ClientUpdateInput): Promise<ClientDetail> {
    return this.clients.update(actor, id, body);
  }

  @RequirePermission('clients.archive')
  @Post('clients/:id/archive')
  archive(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<ClientDetail> {
    return this.clients.archive(actor, id);
  }

  @RequirePermission('clients.archive')
  @Post('clients/:id/restore')
  restore(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<ClientDetail> {
    return this.clients.restore(actor, id);
  }

  @RequirePermission('clients.write')
  @Post('clients/:id/care-team')
  addToCareTeam(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(careTeamAddSchema)) body: CareTeamAddInput): Promise<CareTeamMember[]> {
    return this.clients.addToCareTeam(actor, id, body.membershipId);
  }

  @RequirePermission('clients.write')
  @Delete('clients/:id/care-team/:membershipId')
  removeFromCareTeam(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Param('membershipId', uuid) membershipId: string): Promise<CareTeamMember[]> {
    return this.clients.removeFromCareTeam(actor, id, membershipId);
  }

  @RequirePermission('clients.read')
  @Get('custom-fields')
  listCustomFields(@CurrentActor() actor: Actor, @Query('entity') entity?: string, @Query('archived') archived?: string): Promise<CustomFieldDefinition[]> {
    const parsed = entity ? customFieldEntitySchema.safeParse(entity) : null;
    const includeArchived = archived === 'true' && actor.permissions.has('organization.manage');
    return this.customFields.list(actor.orgId, parsed?.success ? parsed.data : undefined, includeArchived);
  }

  @RequirePermission('organization.manage')
  @Post('custom-fields')
  createCustomField(@CurrentActor() actor: Actor, @Body(new ZodBody(customFieldInputSchema)) body: CustomFieldInput): Promise<CustomFieldDefinition> {
    return this.customFields.create(actor.orgId, body);
  }

  @RequirePermission('organization.manage')
  @Patch('custom-fields/:id')
  updateCustomField(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(customFieldUpdateSchema)) body: CustomFieldUpdate): Promise<CustomFieldDefinition> {
    return this.customFields.update(actor.orgId, id, body);
  }
}
