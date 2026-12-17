import { Module } from '@nestjs/common';
import { AppointmentsController, ClientAppointmentsController, PortalAppointmentsController, ServicesController } from './appointments.controller';
import { AppointmentsService } from './appointments.service';

/** Citas: servicios, horario de atención de cada profesional, agenda y solicitudes del portal. */
@Module({
  controllers: [AppointmentsController, ServicesController, ClientAppointmentsController, PortalAppointmentsController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
