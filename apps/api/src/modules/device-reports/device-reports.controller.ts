import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import {
  DeviceReport,
  DeviceReportConfirm,
  deviceReportConfirmSchema,
  DeviceReportPage,
  DeviceReportsQuery,
  deviceReportsQuerySchema,
  DeviceReportUploadQuery,
  deviceReportUploadQuerySchema,
} from '@sn/shared';
import type { Request, Response } from 'express';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { DeviceReportsService } from './device-reports.service';

const uuid = new ParseUUIDPipe();

/** Reportes de InBody de un cliente, desde su ficha. */
@AllowKinds('member')
@Controller('clients/:clientId/device-reports')
export class DeviceReportsController {
  constructor(private readonly reports: DeviceReportsService) {}

  @RequirePermission('measurements.read')
  @Get()
  list(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(deviceReportsQuerySchema)) query: DeviceReportsQuery,
  ): Promise<DeviceReportPage> {
    return this.reports.list(actor, clientId, query);
  }

  /** El cuerpo es el PDF o el CSV tal cual; el nombre del archivo va en la dirección. */
  @RequirePermission('measurements.write')
  @Post()
  upload(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(deviceReportUploadQuerySchema)) query: DeviceReportUploadQuery,
    @Req() req: Request,
  ): Promise<DeviceReport> {
    return this.reports.upload(actor, clientId, query, req.body);
  }

  @RequirePermission('measurements.read')
  @Get(':id')
  get(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<DeviceReport> {
    return this.reports.get(actor, clientId, id);
  }

  @RequirePermission('measurements.read')
  @Get(':id/file')
  async file(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.reports.file(actor, clientId, id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return new StreamableFile(file.body, {
      type: file.mimeType,
      length: file.body.length,
      disposition: `${file.mimeType === 'application/pdf' ? 'inline' : 'attachment'}; filename="${file.name}"`,
    });
  }

  @RequirePermission('measurements.write')
  @Post(':id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(deviceReportConfirmSchema)) body: DeviceReportConfirm,
  ): Promise<DeviceReport> {
    return this.reports.confirm(actor, clientId, id, body);
  }

  @RequirePermission('measurements.write')
  @Post(':id/discard')
  @HttpCode(200)
  discard(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<DeviceReport> {
    return this.reports.discard(actor, clientId, id);
  }
}
