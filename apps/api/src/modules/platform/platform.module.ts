import { Global, Module } from '@nestjs/common';
import { BrandingController } from './branding.controller';
import { BrandingService } from './branding.service';
import { OrganizationsService } from './organizations.service';
import { PublicController } from './public.controller';
import { SecurityController } from './security.controller';

@Global()
@Module({
  controllers: [PublicController, BrandingController, SecurityController],
  providers: [OrganizationsService, BrandingService],
  exports: [OrganizationsService],
})
export class PlatformModule {}
