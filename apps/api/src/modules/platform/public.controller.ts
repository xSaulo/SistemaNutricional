import { Controller, Get, Req, Res } from '@nestjs/common';
import type { PublicOrganization } from '@sn/shared';
import type { Request, Response } from 'express';
import { Public } from '../../common/auth/decorators';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { BrandingService } from './branding.service';
import { OrganizationsService } from './organizations.service';

/** Datos públicos de la organización del dominio: nombre, estado y marca. */
@Controller('public')
export class PublicController {
  constructor(
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly branding: BrandingService,
  ) {}

  @Public()
  @Get('organization')
  async organization(@Req() req: Request): Promise<PublicOrganization> {
    const org = await this.db.asSystem(() => this.organizations.resolveFromHost(req.hostname));
    if (!org) throw ApiError.notFound('No encontramos una organización en esta dirección.');
    return { id: org.id, slug: org.slug, name: org.name, status: org.status, branding: org.branding };
  }

  /** Logo de la organización del dominio. Se puede guardar en caché: la dirección cambia con cada logo nuevo. */
  @Public()
  @Get('organization/logo')
  async logo(@Req() req: Request, @Res() res: Response): Promise<void> {
    const logo = await this.db.asSystem(async () => {
      const org = await this.organizations.resolveFromHost(req.hostname);
      return org ? this.branding.readLogo(org.id) : null;
    });
    if (!logo) throw ApiError.notFound('Esta organización no tiene logo.');
    res.setHeader('Content-Type', logo.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.send(logo.body);
  }
}
