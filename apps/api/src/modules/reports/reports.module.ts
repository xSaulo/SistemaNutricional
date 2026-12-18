import { Module } from '@nestjs/common';
import { ChecklistModule } from '../checklist/checklist.module';
import { MeasurementsModule } from '../measurements/measurements.module';
import { QuestionnairesModule } from '../questionnaires/questionnaires.module';
import { PortalReportsController, ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [MeasurementsModule, ChecklistModule, QuestionnairesModule],
  controllers: [ReportsController, PortalReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
