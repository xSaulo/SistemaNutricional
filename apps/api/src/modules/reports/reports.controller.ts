import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  type ClientsReport,
  type ClientsReportQuery,
  clientsReportQuerySchema,
  type ProgressReport,
  type ProgressReportQuery,
  progressReportQuerySchema,
  type TeamOverview,
} from '@sn/shared';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ReportsService } from './reports.service';

const uuid = new ParseUUIDPipe();

/** Reportes del equipo. Cada parte sale según los permisos de quien consulta. */
@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @RequirePermission('clients.read')
  @Get('reports/clients')
  clients(@CurrentActor() actor: Actor, @Query(new ZodBody(clientsReportQuerySchema)) query: ClientsReportQuery): Promise<ClientsReport> {
    return this.reports.clientsOverview(actor, query);
  }

  @RequirePermission('clients.read')
  @Get('reports/overview')
  overview(@CurrentActor() actor: Actor): Promise<TeamOverview> {
    return this.reports.teamOverview(actor);
  }

  @RequirePermission('clients.read')
  @Get('clients/:clientId/progress-report')
  progress(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(progressReportQuerySchema)) query: ProgressReportQuery,
  ): Promise<ProgressReport> {
    return this.reports.progressForMember(actor, clientId, query);
  }
}

/** «Mi avance» en el portal: siempre el cliente de la sesión. */
@AllowKinds('client')
@Controller('portal')
export class PortalReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('progress-report')
  progress(@CurrentActor() actor: Actor, @Query(new ZodBody(progressReportQuerySchema)) query: ProgressReportQuery): Promise<ProgressReport> {
    return this.reports.progressForClient(actor, query);
  }
}
