import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { ChecklistModule } from '../checklist/checklist.module';
import { MessagingModule } from '../messaging/messaging.module';
import { AiModule } from '../ai/ai.module';
import { DeviceReportsModule } from '../device-reports/device-reports.module';
import { SiteModule } from '../site/site.module';
import { PhotosModule } from '../photos/photos.module';
import { MeasurementsModule } from '../measurements/measurements.module';
import { NutritionModule } from '../nutrition/nutrition.module';
import { QuestionnairesModule } from '../questionnaires/questionnaires.module';
import { RecordsModule } from '../records/records.module';
import { RemindersModule } from '../reminders/reminders.module';
import { TrainingModule } from '../training/training.module';
import { ClientPrivacyController, PortalPrivacyController, PrivacyRequestsController } from './privacy.controller';
import { PrivacyService } from './privacy.service';

/** Datos del titular: exportación de los datos de un cliente y solicitudes sobre sus datos. */
@Module({
  imports: [RecordsModule, MeasurementsModule, NutritionModule, ChecklistModule, TrainingModule, QuestionnairesModule, RemindersModule, AppointmentsModule, MessagingModule, PhotosModule, DeviceReportsModule, SiteModule, AiModule],
  controllers: [ClientPrivacyController, PrivacyRequestsController, PortalPrivacyController],
  providers: [PrivacyService],
  exports: [PrivacyService],
})
export class PrivacyModule {}
