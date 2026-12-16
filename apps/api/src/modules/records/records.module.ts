import { Module } from '@nestjs/common';
import { ConsentsService } from './consents.service';
import { ConsultationsService } from './consultations.service';
import { DocumentsService } from './documents.service';
import { ConsentDocumentsController, RecordsController } from './records.controller';
import { RecordsService } from './records.service';

@Module({
  controllers: [RecordsController, ConsentDocumentsController],
  providers: [RecordsService, ConsultationsService, DocumentsService, ConsentsService],
  exports: [ConsentsService, RecordsService, ConsultationsService],
})
export class RecordsModule {}
