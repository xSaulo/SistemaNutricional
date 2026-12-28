import { Module } from '@nestjs/common';
import { RecordsModule } from '../records/records.module';
import { NutritionModule } from '../nutrition/nutrition.module';
import { TrainingModule } from '../training/training.module';
import { ClientChecklistController, PortalChecklistController } from './checklist.controller';
import { ChecklistService } from './checklist.service';

/** Checklist diario del cliente y adherencia (comidas, suplementos, agua y entrenamiento). */
@Module({
  imports: [NutritionModule, TrainingModule, RecordsModule],
  controllers: [PortalChecklistController, ClientChecklistController],
  providers: [ChecklistService],
  exports: [ChecklistService],
})
export class ChecklistModule {}
