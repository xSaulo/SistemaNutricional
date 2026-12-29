import { Module } from '@nestjs/common';
import { ChecklistModule } from '../checklist/checklist.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PhotosModule } from '../photos/photos.module';
import { QuestionnairesModule } from '../questionnaires/questionnaires.module';
import { TrainingModule } from '../training/training.module';
import { ActivityController } from './activity.controller';
import { ActivityService } from './activity.service';

@Module({
  imports: [ChecklistModule, TrainingModule, PhotosModule, QuestionnairesModule, MessagingModule],
  controllers: [ActivityController],
  providers: [ActivityService],
})
export class ActivityModule {}
