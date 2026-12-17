import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { LearningResource, LearningResourceInput, learningResourceInputSchema, LearningResourceSummary } from '@sn/shared';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { LearningService } from './learning.service';

const uuid = new ParseUUIDPipe();

/** Guías para el equipo: cualquier miembro las lee; escribirlas pide `learning.manage`. */
@AllowKinds('member')
@Controller('learning-resources')
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  @Get()
  list(@CurrentActor() actor: Actor): Promise<LearningResourceSummary[]> {
    return this.learning.list(actor);
  }

  @Get(':id')
  get(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<LearningResource> {
    return this.learning.get(actor, id);
  }

  @RequirePermission('learning.manage')
  @Post()
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(learningResourceInputSchema)) body: LearningResourceInput): Promise<LearningResource> {
    return this.learning.create(actor, body);
  }

  @RequirePermission('learning.manage')
  @Put(':id')
  update(
    @CurrentActor() actor: Actor,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(learningResourceInputSchema)) body: LearningResourceInput,
  ): Promise<LearningResource> {
    return this.learning.update(actor, id, body);
  }

  @RequirePermission('learning.manage')
  @Post(':id/copy')
  copy(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<LearningResource> {
    return this.learning.copy(actor, id);
  }

  @RequirePermission('learning.manage')
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<void> {
    await this.learning.remove(actor, id);
  }
}

/** Guías en el portal del cliente. */
@AllowKinds('client')
@Controller('portal/learning-resources')
export class PortalLearningController {
  constructor(private readonly learning: LearningService) {}

  @Get()
  list(@CurrentActor() actor: Actor): Promise<LearningResourceSummary[]> {
    return this.learning.portalList(actor);
  }

  @Get(':id')
  get(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<LearningResource> {
    return this.learning.portalGet(actor, id);
  }
}
