import { Global, Module } from '@nestjs/common';
import { OrganizationsService } from './organizations.service';
import { PublicController } from './public.controller';

@Global()
@Module({
  controllers: [PublicController],
  providers: [OrganizationsService],
  exports: [OrganizationsService],
})
export class PlatformModule {}
