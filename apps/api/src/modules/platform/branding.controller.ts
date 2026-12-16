import { Body, Controller, Delete, Get, Put, Req } from '@nestjs/common';
import { BrandingInput, brandingInputSchema, PublicBranding } from '@sn/shared';
import type { Request } from 'express';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { BrandingService } from './branding.service';

@Controller('branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @AllowKinds('member')
  @Get()
  get(@CurrentActor() actor: Actor): Promise<PublicBranding> {
    return this.branding.get(actor.orgId);
  }

  @RequirePermission('organization.manage')
  @Put()
  update(@CurrentActor() actor: Actor, @Body(new ZodBody(brandingInputSchema)) body: BrandingInput): Promise<PublicBranding> {
    return this.branding.update(actor.orgId, body);
  }

  /** El cuerpo es la imagen tal cual (Content-Type image/png, image/jpeg o image/webp). */
  @RequirePermission('organization.manage')
  @Put('logo')
  setLogo(@CurrentActor() actor: Actor, @Req() req: Request): Promise<PublicBranding> {
    return this.branding.setLogo(actor, req.body);
  }

  @RequirePermission('organization.manage')
  @Delete('logo')
  removeLogo(@CurrentActor() actor: Actor): Promise<PublicBranding> {
    return this.branding.removeLogo(actor);
  }
}
