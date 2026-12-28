import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { ConsentsService } from './consents.service';
import { ConsultationsService } from './consultations.service';
import { DocumentsService } from './documents.service';
import { ConsentDocumentsController, ConsultationLinksController, RecordsController } from './records.controller';
import { RecordsService } from './records.service';

@Module({
  imports: [AppointmentsModule],
  controllers: [RecordsController, ConsentDocumentsController, ConsultationLinksController],
  providers: [RecordsService, ConsultationsService, DocumentsService, ConsentsService],
  exports: [ConsentsService, RecordsService, ConsultationsService],
})
export class RecordsModule {}
