import { Global, Module } from '@nestjs/common';
import { BrandingController } from './branding.controller';
import { BrandingService } from './branding.service';
import { OrganizationsService } from './organizations.service';
import { PartitionsService } from './partitions.service';
import { PublicController } from './public.controller';

@Global()
@Module({
  controllers: [PublicController, BrandingController],
  providers: [OrganizationsService, BrandingService, PartitionsService],
  exports: [OrganizationsService],
})
export class PlatformModule {}
