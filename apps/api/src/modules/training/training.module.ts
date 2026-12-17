import { Module } from '@nestjs/common';
import { ExercisesService } from './exercises.service';
import { RoutinesService } from './routines.service';
import { ExercisesController, PortalTrainingController, RoutinesController } from './training.controller';
import { WorkoutsService } from './workouts.service';

/** Ejercicios, rutinas de entrenamiento y registro de lo hecho. */
@Module({
  controllers: [ExercisesController, RoutinesController, PortalTrainingController],
  providers: [ExercisesService, RoutinesService, WorkoutsService],
  exports: [WorkoutsService, RoutinesService],
})
export class TrainingModule {}
