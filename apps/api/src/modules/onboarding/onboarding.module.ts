import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { MeasurementsModule } from '../measurements/measurements.module';
import { NutritionModule } from '../nutrition/nutrition.module';
import { QuestionnairesModule } from '../questionnaires/questionnaires.module';
import { RecordsModule } from '../records/records.module';
import { TrainingModule } from '../training/training.module';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';

@Module({
  imports: [RecordsModule, MeasurementsModule, NutritionModule, TrainingModule, QuestionnairesModule, AppointmentsModule],
  controllers: [OnboardingController],
  providers: [OnboardingService],
})
export class OnboardingModule {}
