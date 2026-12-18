import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { LeadsController, PublicSiteController, SiteController } from './site.controller';
import { SiteService } from './site.service';

/** Sitio público de la organización y solicitudes de contacto. */
@Module({
  imports: [AppointmentsModule],
  controllers: [SiteController, LeadsController, PublicSiteController],
  providers: [SiteService],
  exports: [SiteService],
})
export class SiteModule {}
