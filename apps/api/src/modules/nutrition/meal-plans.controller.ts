import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  type PortalMealPlan,
  MealPlan,
  MealPlanContent,
  mealPlanContentSchema,
  MealPlanCreate,
  mealPlanCreateSchema,
  MealPlanSummary,
  SaveAsTemplateInput,
  saveAsTemplateSchema,
  TemplateListQuery,
  templateListQuerySchema,
} from '@sn/shared';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { MealPlansService } from './meal-plans.service';

const uuid = new ParseUUIDPipe();

/** Planes alimenticios de los clientes. Todas las rutas verifican que el actor atiende al cliente. */
@Controller()
export class MealPlansController {
  constructor(private readonly plans: MealPlansService) {}

  @RequirePermission('nutrition.plans.read')
  @Get('clients/:clientId/meal-plans')
  list(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<MealPlanSummary[]> {
    return this.plans.listForClient(actor, clientId);
  }

  @RequirePermission('nutrition.plans.read')
  @Get('clients/:clientId/meal-plans/:id')
  get(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<MealPlan> {
    return this.plans.getForClient(actor, clientId, id);
  }

  @RequirePermission('nutrition.plans.write')
  @Post('clients/:clientId/meal-plans')
  create(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(mealPlanCreateSchema)) body: MealPlanCreate,
  ): Promise<MealPlan> {
    return this.plans.createForClient(actor, clientId, body);
  }

  @RequirePermission('nutrition.plans.write')
  @Put('clients/:clientId/meal-plans/:id')
  save(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(mealPlanContentSchema)) body: MealPlanContent,
  ): Promise<MealPlan> {
    return this.plans.saveForClient(actor, clientId, id, body);
  }

  @RequirePermission('nutrition.plans.write')
  @Post('clients/:clientId/meal-plans/:id/publish')
  publish(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<MealPlan> {
    return this.plans.publish(actor, clientId, id);
  }

  @RequirePermission('nutrition.plans.write')
  @Post('clients/:clientId/meal-plans/:id/archive')
  archive(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<MealPlan> {
    return this.plans.archiveForClient(actor, clientId, id);
  }

  @RequirePermission('nutrition.plans.write')
  @Post('clients/:clientId/meal-plans/:id/save-as-template')
  saveAsTemplate(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(saveAsTemplateSchema)) body: SaveAsTemplateInput,
  ): Promise<MealPlan> {
    return this.plans.saveAsTemplate(actor, clientId, id, body);
  }

  // ---------------------------------------------------------------------------
  // Plantillas
  // ---------------------------------------------------------------------------

  @RequirePermission('nutrition.plans.read')
  @Get('meal-plan-templates')
  templates(@CurrentActor() actor: Actor, @Query(new ZodBody(templateListQuerySchema)) query: TemplateListQuery): Promise<MealPlanSummary[]> {
    return this.plans.listTemplates(actor, query.archived);
  }

  @RequirePermission('nutrition.plans.read')
  @Get('meal-plan-templates/:id')
  template(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<MealPlan> {
    return this.plans.getTemplate(actor, id);
  }

  @RequirePermission('nutrition.plans.write')
  @Post('meal-plan-templates')
  createTemplate(@CurrentActor() actor: Actor, @Body(new ZodBody(mealPlanCreateSchema)) body: MealPlanCreate): Promise<MealPlan> {
    return this.plans.createTemplate(actor, body);
  }

  @RequirePermission('nutrition.plans.write')
  @Put('meal-plan-templates/:id')
  saveTemplate(
    @CurrentActor() actor: Actor,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(mealPlanContentSchema)) body: MealPlanContent,
  ): Promise<MealPlan> {
    return this.plans.saveTemplate(actor, id, body);
  }

  @RequirePermission('nutrition.plans.write')
  @Post('meal-plan-templates/:id/archive')
  archiveTemplate(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<MealPlan> {
    return this.plans.setTemplateArchived(actor, id, true);
  }

  @RequirePermission('nutrition.plans.write')
  @Post('meal-plan-templates/:id/restore')
  restoreTemplate(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<MealPlan> {
    return this.plans.setTemplateArchived(actor, id, false);
  }
}

/** Plan vigente en el portal del cliente, para bajarlo en PDF (D163). Siempre sobre el cliente de la sesión. */
@AllowKinds('client')
@Controller('portal/meal-plan')
export class PortalMealPlanController {
  constructor(private readonly plans: MealPlansService) {}

  @Get()
  current(@CurrentActor() actor: Actor): Promise<PortalMealPlan> {
    return this.plans.forPortal(actor);
  }
}
