import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { type ClientDayActivity, type DayActivityQuery, dayActivityQuerySchema } from '@sn/shared';
import type { Request } from 'express';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ActivityService } from './activity.service';

const uuid = new ParseUUIDPipe();

/** Seguimiento del día del cliente (D160), para el equipo. */
@AllowKinds('member')
@Controller('clients/:clientId/day-activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @RequirePermission('clients.read')
  @Get()
  day(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(dayActivityQuerySchema)) query: DayActivityQuery,
    @Req() req: Request,
  ): Promise<ClientDayActivity> {
    return this.activity.dayForMember(actor, clientId, query.date, { ip: req.ip, userAgent: req.get('user-agent') ?? undefined, requestId: req.requestId });
  }
}
