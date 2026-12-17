import { Module } from '@nestjs/common';
import { LearningController, PortalLearningController } from './learning.controller';
import { LearningService } from './learning.service';

/** Guías para el cliente: pesar alimentos, medir porciones y el agua del día. */
@Module({
  controllers: [LearningController, PortalLearningController],
  providers: [LearningService],
})
export class LearningModule {}
