import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ClientDetail,
  Lead,
  LeadConvertInput,
  leadConvertSchema,
  leadInputSchema,
  LeadPage,
  LeadsQuery,
  leadsQuerySchema,
  LeadStatusInput,
  leadStatusSchema,
  PublicSite,
  SITE_RULES,
  SiteData,
  siteInputSchema,
  SiteSettings,
} from '@sn/shared';
import type { Request } from 'express';
import type { z } from 'zod';
import { AllowKinds, CurrentActor, Public, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { DatabaseService } from '../../database/database.service';
import { OrganizationsService } from '../platform/organizations.service';
import { SiteService } from './site.service';

const uuid = new ParseUUIDPipe();

/** Configuración del sitio público, desde «Configuración». */
@AllowKinds('member')
@Controller('site')
export class SiteController {
  constructor(private readonly site: SiteService) {}

  @RequirePermission('organization.manage')
  @Get()
  get(@CurrentActor() actor: Actor): Promise<SiteSettings> {
    return this.site.settings(actor);
  }

  @RequirePermission('organization.manage')
  @Put()
  save(@CurrentActor() actor: Actor, @Body(new ZodBody(siteInputSchema)) body: SiteData): Promise<SiteSettings> {
    return this.site.save(actor, body);
  }
}

/** Solicitudes de contacto que llegan desde el sitio («Interesados»). */
@AllowKinds('member')
@Controller('leads')
export class LeadsController {
  constructor(private readonly site: SiteService) {}

  @RequirePermission('leads.manage')
  @Get()
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(leadsQuerySchema)) query: LeadsQuery): Promise<LeadPage> {
    return this.site.list(actor, query);
  }

  @RequirePermission('leads.manage')
  @Get('new-count')
  async newCount(@CurrentActor() actor: Actor): Promise<{ count: number }> {
    return { count: await this.site.newCount(actor) };
  }

  @RequirePermission('leads.manage')
  @Patch(':id')
  setStatus(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(leadStatusSchema)) body: LeadStatusInput): Promise<Lead> {
    return this.site.setStatus(actor, id, body);
  }

  @RequirePermission('leads.manage')
  @Post(':id/convert')
  @HttpCode(200)
  convert(
    @CurrentActor() actor: Actor,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(leadConvertSchema)) body: LeadConvertInput,
  ): Promise<{ lead: Lead; client: ClientDetail }> {
    return this.site.convert(actor, id, body);
  }
}

/** Organizaciones que muestran su sitio: las que están en prueba vigente o al día. */
function siteIsOpen(org: { status: string; trialEndsAt: Date | null }, now = new Date()): boolean {
  if (org.status === 'trial') return !org.trialEndsAt || org.trialEndsAt > now;
  return org.status === 'active' || org.status === 'past_due';
}

/**
 * Sitio público, sin sesión. La organización sale de la dirección (como en
 * /public/organization); después todo corre como esa organización, con RLS.
 */
@Controller('public')
export class PublicSiteController {
  constructor(
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly site: SiteService,
  ) {}

  private async organization(req: Request) {
    const org = await this.db.asSystem(() => this.organizations.resolveFromHost(req.hostname));
    if (!org || !siteIsOpen(org)) throw ApiError.notFound('Esta organización no tiene sitio publicado.');
    return org;
  }

  @Public()
  @Get('site')
  async get(@Req() req: Request): Promise<PublicSite> {
    const org = await this.organization(req);
    const site = await this.db.asTenant({ orgId: org.id, userId: '' }, () => this.site.publicSite(org.id, org.name));
    if (!site) throw ApiError.notFound('Esta organización no tiene sitio publicado.');
    return site;
  }

  @Public()
  @Throttle({ default: { limit: SITE_RULES.leadsPerMinute, ttl: 60_000 } })
  @Post('leads')
  @HttpCode(202)
  async lead(@Req() req: Request, @Body(new ZodBody(leadInputSchema)) body: z.output<typeof leadInputSchema>): Promise<{ ok: true }> {
    const org = await this.organization(req);
    await this.db.asTenant({ orgId: org.id, userId: '' }, () => this.site.createLead(org.id, org.name, body));
    return { ok: true };
  }
}
