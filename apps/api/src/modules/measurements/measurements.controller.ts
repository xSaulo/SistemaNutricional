import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  LatestMetricValue,
  MeasurementInput,
  measurementInputSchema,
  MeasurementListQuery,
  measurementListQuerySchema,
  MeasurementSession,
  MeasurementUpdate,
  measurementUpdateSchema,
  MetricDefinition,
  MetricSeries,
  Page,
  SeriesQuery,
  seriesQuerySchema,
} from '@sn/shared';
import { CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { MeasurementsService } from './measurements.service';

const uuid = new ParseUUIDPipe();

/** Mediciones del cliente. Todas las rutas verifican que el actor atiende al cliente. */
@Controller()
export class MeasurementsController {
  constructor(private readonly measurements: MeasurementsService) {}

  @RequirePermission('measurements.read')
  @Get('metric-definitions')
  definitions(@CurrentActor() actor: Actor): Promise<MetricDefinition[]> {
    return this.measurements.definitions(actor);
  }

  @RequirePermission('measurements.read')
  @Get('clients/:clientId/measurements')
  list(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(measurementListQuerySchema)) query: MeasurementListQuery,
  ): Promise<Page<MeasurementSession>> {
    return this.measurements.list(actor, clientId, query);
  }

  // Las rutas fijas van antes de ":id".
  @RequirePermission('measurements.read')
  @Get('clients/:clientId/measurements/latest')
  latest(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<LatestMetricValue[]> {
    return this.measurements.latest(actor, clientId);
  }

  @RequirePermission('measurements.read')
  @Get('clients/:clientId/measurements/series')
  series(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(seriesQuerySchema)) query: SeriesQuery,
  ): Promise<MetricSeries[]> {
    return this.measurements.series(actor, clientId, query);
  }

  @RequirePermission('measurements.read')
  @Get('clients/:clientId/measurements/:id')
  get(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<MeasurementSession> {
    return this.measurements.get(actor, clientId, id);
  }

  @RequirePermission('measurements.write')
  @Post('clients/:clientId/measurements')
  create(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(measurementInputSchema)) body: MeasurementInput,
  ): Promise<MeasurementSession> {
    return this.measurements.create(actor, clientId, body);
  }

  @RequirePermission('measurements.write')
  @Patch('clients/:clientId/measurements/:id')
  update(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(measurementUpdateSchema)) body: MeasurementUpdate,
  ): Promise<MeasurementSession> {
    return this.measurements.update(actor, clientId, id, body);
  }
}
