import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  Page,
  PortalQuestionnaire,
  QuestionnaireComparison,
  questionnaireCompareQuerySchema,
  QuestionnaireContent,
  questionnaireContentSchema,
  QuestionnaireCreate,
  questionnaireCreateSchema,
  QuestionnaireHistoryQuery,
  questionnaireHistoryQuerySchema,
  QuestionnaireOverview,
  QuestionnaireResponse,
  QuestionnaireResponseSummary,
  QuestionnaireReviewInput,
  QuestionnaireReviewItem,
  questionnaireReviewSchema,
  QuestionnaireScheduleData,
  questionnaireScheduleInputSchema,
  QuestionnaireSubmit,
  questionnaireSubmitSchema,
  QuestionnaireTemplate,
  questionnaireTemplateListQuerySchema,
  QuestionnaireTemplateSummary,
} from '@sn/shared';
import { z } from 'zod';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { QuestionnairesService } from './questionnaires.service';
import { QuestionnaireTemplatesService } from './templates.service';

const uuid = new ParseUUIDPipe();

/** Plantillas del cuestionario semanal. */
@Controller('questionnaire-templates')
export class QuestionnaireTemplatesController {
  constructor(private readonly templates: QuestionnaireTemplatesService) {}

  @RequirePermission('questionnaires.read')
  @Get()
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(questionnaireTemplateListQuerySchema)) query: z.output<typeof questionnaireTemplateListQuerySchema>): Promise<QuestionnaireTemplateSummary[]> {
    return this.templates.list(actor, query.archived);
  }

  @RequirePermission('questionnaires.read')
  @Get(':id')
  get(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<QuestionnaireTemplate> {
    return this.templates.get(actor, id);
  }

  @RequirePermission('questionnaires.manage')
  @Post()
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(questionnaireCreateSchema)) body: QuestionnaireCreate): Promise<QuestionnaireTemplate> {
    return this.templates.create(actor, body);
  }

  @RequirePermission('questionnaires.manage')
  @Put(':id')
  save(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(questionnaireContentSchema)) body: QuestionnaireContent): Promise<QuestionnaireTemplate> {
    return this.templates.save(actor, id, body);
  }

  @RequirePermission('questionnaires.manage')
  @HttpCode(200)
  @Post(':id/publish')
  publish(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<QuestionnaireTemplate> {
    return this.templates.publish(actor, id);
  }

  @RequirePermission('questionnaires.manage')
  @Post(':id/new-version')
  newVersion(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<QuestionnaireTemplate> {
    return this.templates.newVersion(actor, id);
  }

  @RequirePermission('questionnaires.manage')
  @HttpCode(200)
  @Post(':id/retire')
  retire(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<{ deleted: boolean; template: QuestionnaireTemplate | null }> {
    return this.templates.retire(actor, id);
  }

  @RequirePermission('questionnaires.manage')
  @HttpCode(200)
  @Post(':id/restore')
  restore(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<QuestionnaireTemplate> {
    return this.templates.restore(actor, id);
  }
}

/** Cuestionario de cada cliente y lo que hay por revisar. */
@Controller()
export class ClientQuestionnaireController {
  constructor(private readonly questionnaires: QuestionnairesService) {}

  @RequirePermission('questionnaires.read')
  @Get('questionnaire-reviews')
  toReview(@CurrentActor() actor: Actor, @Query(new ZodBody(questionnaireHistoryQuerySchema)) query: QuestionnaireHistoryQuery): Promise<Page<QuestionnaireReviewItem>> {
    return this.questionnaires.toReview(actor, query);
  }

  @RequirePermission('questionnaires.read')
  @Get('clients/:clientId/questionnaire')
  overview(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<QuestionnaireOverview> {
    return this.questionnaires.overview(actor, clientId);
  }

  @RequirePermission('questionnaires.manage')
  @Put('clients/:clientId/questionnaire/schedule')
  saveSchedule(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(questionnaireScheduleInputSchema)) body: QuestionnaireScheduleData,
  ): Promise<QuestionnaireOverview> {
    return this.questionnaires.saveSchedule(actor, clientId, body);
  }

  @RequirePermission('questionnaires.manage')
  @Post('clients/:clientId/questionnaire/send-now')
  sendNow(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<QuestionnaireResponse> {
    return this.questionnaires.sendNow(actor, clientId);
  }

  @RequirePermission('questionnaires.read')
  @Get('clients/:clientId/questionnaire/responses')
  history(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(questionnaireHistoryQuerySchema)) query: QuestionnaireHistoryQuery,
  ): Promise<Page<QuestionnaireResponseSummary>> {
    return this.questionnaires.historyForMember(actor, clientId, query);
  }

  @RequirePermission('questionnaires.read')
  @Get('clients/:clientId/questionnaire/compare')
  compare(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(questionnaireCompareQuerySchema)) query: z.output<typeof questionnaireCompareQuerySchema>,
  ): Promise<QuestionnaireComparison> {
    return this.questionnaires.compare(actor, clientId, query.weeks);
  }

  @RequirePermission('questionnaires.read')
  @Get('clients/:clientId/questionnaire/responses/:id')
  get(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<QuestionnaireResponse> {
    return this.questionnaires.getForMember(actor, clientId, id);
  }

  @RequirePermission('questionnaires.manage')
  @HttpCode(200)
  @Post('clients/:clientId/questionnaire/responses/:id/review')
  review(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(questionnaireReviewSchema)) body: QuestionnaireReviewInput,
  ): Promise<QuestionnaireResponse> {
    return this.questionnaires.review(actor, clientId, id, body);
  }
}

/** Cuestionario en el portal del cliente. Siempre sobre el cliente de la sesión. */
@AllowKinds('client')
@Controller('portal/questionnaire')
export class PortalQuestionnaireController {
  constructor(private readonly questionnaires: QuestionnairesService) {}

  @Get()
  current(@CurrentActor() actor: Actor): Promise<PortalQuestionnaire> {
    return this.questionnaires.portal(actor);
  }

  @Get('history')
  history(@CurrentActor() actor: Actor, @Query(new ZodBody(questionnaireHistoryQuerySchema)) query: QuestionnaireHistoryQuery): Promise<Page<QuestionnaireResponseSummary>> {
    return this.questionnaires.historyForClient(actor, query);
  }

  @Get('responses/:id')
  get(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<QuestionnaireResponse> {
    return this.questionnaires.getForClient(actor, id);
  }

  @Put('responses/:id')
  submit(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(questionnaireSubmitSchema)) body: QuestionnaireSubmit): Promise<QuestionnaireResponse> {
    return this.questionnaires.submit(actor, id, body);
  }
}
