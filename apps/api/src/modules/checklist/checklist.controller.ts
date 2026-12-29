import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  AdherenceQuery,
  adherenceQuerySchema,
  AdherenceReport,
  ChecklistDay,
  ChecklistDayQuery,
  checklistDayQuerySchema,
  ChecklistFood,
  checklistFoodSchema,
  ChecklistMark,
  checklistMarkSchema,
  ChecklistUnmark,
  checklistUnmarkSchema,
  WaterInput,
  waterInputSchema,
} from '@sn/shared';
import { z } from 'zod';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ChecklistService } from './checklist.service';

const uuid = new ParseUUIDPipe();
const requiredDateQuery = checklistDayQuerySchema.required();

/** Checklist del día en el portal del cliente. Siempre sobre el cliente de la sesión. */
@AllowKinds('client')
@Controller('portal')
export class PortalChecklistController {
  constructor(private readonly checklist: ChecklistService) {}

  @Get('checklist')
  day(@CurrentActor() actor: Actor, @Query(new ZodBody(checklistDayQuerySchema)) query: ChecklistDayQuery): Promise<ChecklistDay> {
    return this.checklist.dayForClient(actor, query.date);
  }

  @HttpCode(200)
  @Post('checklist/marks')
  mark(@CurrentActor() actor: Actor, @Body(new ZodBody(checklistMarkSchema)) body: ChecklistMark): Promise<ChecklistDay> {
    return this.checklist.mark(actor, body);
  }

  @HttpCode(200)
  @Post('checklist/unmark')
  unmark(@CurrentActor() actor: Actor, @Body(new ZodBody(checklistUnmarkSchema)) body: ChecklistUnmark): Promise<ChecklistDay> {
    return this.checklist.unmark(actor, body);
  }

  /** Check de un alimento de una comida (D163). */
  @HttpCode(200)
  @Post('checklist/foods')
  toggleFood(@CurrentActor() actor: Actor, @Body(new ZodBody(checklistFoodSchema)) body: ChecklistFood): Promise<ChecklistDay> {
    return this.checklist.toggleFood(actor, body);
  }

  @HttpCode(200)
  @Post('checklist/water')
  addWater(@CurrentActor() actor: Actor, @Body(new ZodBody(waterInputSchema)) body: WaterInput): Promise<ChecklistDay> {
    return this.checklist.addWater(actor, body);
  }

  @Delete('checklist/water/:id')
  removeWater(
    @CurrentActor() actor: Actor,
    @Param('id', uuid) id: string,
    @Query(new ZodBody(requiredDateQuery)) query: z.infer<typeof requiredDateQuery>,
  ): Promise<ChecklistDay> {
    return this.checklist.removeWater(actor, query.date, id);
  }

  @Get('adherence')
  adherence(@CurrentActor() actor: Actor, @Query(new ZodBody(adherenceQuerySchema)) query: AdherenceQuery): Promise<AdherenceReport> {
    return this.checklist.adherenceForClient(actor, query);
  }
}

/** Lo que ve el profesional: el día del cliente y su adherencia (solo lectura). */
@Controller('clients/:clientId')
export class ClientChecklistController {
  constructor(private readonly checklist: ChecklistService) {}

  @RequirePermission('adherence.read')
  @Get('checklist')
  day(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(checklistDayQuerySchema)) query: ChecklistDayQuery,
  ): Promise<ChecklistDay> {
    return this.checklist.dayForMember(actor, clientId, query.date);
  }

  @RequirePermission('adherence.read')
  @Get('adherence')
  adherence(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(adherenceQuerySchema)) query: AdherenceQuery,
  ): Promise<AdherenceReport> {
    return this.checklist.adherenceForMember(actor, clientId, query);
  }
}
