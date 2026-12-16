import { Controller, Get, Req } from '@nestjs/common';
import type { PublicOrganization } from '@sn/shared';
import type { Request } from 'express';
import { Public } from '../../common/auth/decorators';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { OrganizationsService } from './organizations.service';

/** Datos públicos de la organización del dominio: nombre, estado y marca. */
@Controller('public')
export class PublicController {
  constructor(
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
  ) {}

  @Public()
  @Get('organization')
  async organization(@Req() req: Request): Promise<PublicOrganization> {
    const org = await this.db.asSystem(() => this.organizations.resolveFromHost(req.hostname));
    if (!org) throw ApiError.notFound('No encontramos una organización en esta dirección.');
    return { id: org.id, slug: org.slug, name: org.name, status: org.status, branding: org.branding };
  }
}
