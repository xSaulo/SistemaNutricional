import { Module } from '@nestjs/common';
import { RecordsModule } from '../records/records.module';
import { ChecklistModule } from '../checklist/checklist.module';
import { NutritionModule } from '../nutrition/nutrition.module';
import { TrainingModule } from '../training/training.module';
import { ClientRemindersController, PortalRemindersController } from './reminders.controller';
import { RemindersService } from './reminders.service';

/** Recordatorios del cliente: los que salen del plan y la rutina, y los propios. */
@Module({
  imports: [NutritionModule, TrainingModule, ChecklistModule, RecordsModule],
  controllers: [PortalRemindersController, ClientRemindersController],
  providers: [RemindersService],
  exports: [RemindersService],
})
export class RemindersModule {}
