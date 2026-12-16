import { Module } from '@nestjs/common';
import { NutritionModule } from '../nutrition/nutrition.module';
import { ClientChecklistController, PortalChecklistController } from './checklist.controller';
import { ChecklistService } from './checklist.service';

/** Checklist diario del cliente y adherencia. */
@Module({
  imports: [NutritionModule],
  controllers: [PortalChecklistController, ClientChecklistController],
  providers: [ChecklistService],
})
export class ChecklistModule {}
