import { Module } from '@nestjs/common';
import { ClientQuestionnaireController, PortalQuestionnaireController, QuestionnaireTemplatesController } from './questionnaires.controller';
import { QuestionnairesService } from './questionnaires.service';
import { QuestionnaireTemplatesService } from './templates.service';

/** Cuestionario semanal: plantillas con versiones, horario de cada cliente, respuestas y revisión. */
@Module({
  controllers: [QuestionnaireTemplatesController, ClientQuestionnaireController, PortalQuestionnaireController],
  providers: [QuestionnaireTemplatesService, QuestionnairesService],
  exports: [QuestionnairesService],
})
export class QuestionnairesModule {}
