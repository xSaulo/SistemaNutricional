import { Module } from '@nestjs/common';
import { RecordsModule } from '../records/records.module';
import { FoodsController } from './foods.controller';
import { FoodsService } from './foods.service';
import { MealPlansController, PortalMealPlanController } from './meal-plans.controller';
import { MealPlansService } from './meal-plans.service';

/** Alimentos, intercambios y planes alimenticios. */
@Module({
  imports: [RecordsModule],
  controllers: [FoodsController, MealPlansController, PortalMealPlanController],
  providers: [FoodsService, MealPlansService],
  exports: [MealPlansService],
})
export class NutritionModule {}
