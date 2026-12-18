import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AI_RULES,
  AiProgressRequest,
  aiProgressRequestSchema,
  AiStatus,
  AiSummariesQuery,
  aiSummariesQuerySchema,
  AiSummary,
  AiSummaryPage,
  AiSummaryUpdate,
  aiSummaryUpdateSchema,
} from '@sn/shared';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { AiService } from './ai.service';

const uuid = new ParseUUIDPipe();

/** Borradores de la IA de apoyo, desde la ficha del cliente. */
@AllowKinds('member')
@RequirePermission('ai.use')
@Controller('clients/:clientId/ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status')
  status(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<AiStatus> {
    return this.ai.status(actor, clientId);
  }

  @Throttle({ default: { limit: AI_RULES.requestsPerMinute, ttl: 60_000 } })
  @Post('progress-summary')
  generate(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(aiProgressRequestSchema)) body: AiProgressRequest,
  ): Promise<AiSummary> {
    return this.ai.generateProgress(actor, clientId, body);
  }

  @Get('summaries')
  list(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(aiSummariesQuerySchema)) query: AiSummariesQuery,
  ): Promise<AiSummaryPage> {
    return this.ai.list(actor, clientId, query);
  }

  @Patch('summaries/:id')
  update(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(aiSummaryUpdateSchema)) body: AiSummaryUpdate,
  ): Promise<AiSummary> {
    return this.ai.update(actor, clientId, id, body);
  }

  @Post('summaries/:id/review')
  @HttpCode(200)
  review(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<AiSummary> {
    return this.ai.review(actor, clientId, id);
  }

  @Post('summaries/:id/discard')
  @HttpCode(200)
  discard(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<AiSummary> {
    return this.ai.discard(actor, clientId, id);
  }
}
