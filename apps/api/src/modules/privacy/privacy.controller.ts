import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import {
  DataExport,
  DataRequest,
  DataRequestCreate,
  dataRequestCreateSchema,
  DataRequestListQuery,
  dataRequestListQuerySchema,
  DataRequestUpdate,
  dataRequestUpdateSchema,
  Page,
} from '@sn/shared';
import type { Request, Response } from 'express';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { PrivacyService, RequestMeta } from './privacy.service';

const uuid = new ParseUUIDPipe();
const metaOf = (req: Request): RequestMeta => ({ ip: req.ip, userAgent: req.get('user-agent') ?? undefined, requestId: req.requestId });

function zipResponse(res: Response, file: { body: Buffer; fileName: string }): StreamableFile {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return new StreamableFile(file.body, {
    type: 'application/zip',
    length: file.body.length,
    disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  });
}

/** Datos del titular de un cliente, para el equipo (`privacy.manage`). */
@AllowKinds('member')
@RequirePermission('privacy.manage')
@Controller('clients/:clientId/privacy')
export class ClientPrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('exports')
  exports(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<DataExport[]> {
    return this.privacy.listExports(actor, clientId);
  }

  @Post('exports')
  requestExport(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<DataExport> {
    return this.privacy.requestExport(actor, clientId);
  }

  @Get('exports/:id/file')
  async download(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return zipResponse(res, await this.privacy.download(actor, clientId, id, metaOf(req)));
  }

  @Get('requests')
  requests(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<DataRequest[]> {
    return this.privacy.listForClient(actor, clientId);
  }

  @Post('requests')
  createRequest(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(dataRequestCreateSchema)) body: DataRequestCreate,
  ): Promise<DataRequest> {
    return this.privacy.createRequest(actor, clientId, body);
  }
}

/** Solicitudes de todos los clientes que atiende el usuario. */
@AllowKinds('member')
@RequirePermission('privacy.manage')
@Controller('privacy/requests')
export class PrivacyRequestsController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(dataRequestListQuerySchema)) query: DataRequestListQuery): Promise<Page<DataRequest>> {
    return this.privacy.list(actor, query);
  }

  @Get('count')
  count(@CurrentActor() actor: Actor): Promise<{ open: number; overdue: number }> {
    return this.privacy.openCount(actor);
  }

  @Patch(':id')
  update(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(dataRequestUpdateSchema)) body: DataRequestUpdate): Promise<DataRequest> {
    return this.privacy.update(actor, id, body);
  }
}

/** «Mis datos» en el portal: descargar los propios datos y hacer solicitudes. */
@AllowKinds('client')
@Controller('portal/privacy')
export class PortalPrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('exports')
  exports(@CurrentActor() actor: Actor): Promise<DataExport[]> {
    return this.privacy.listExports(actor, null);
  }

  @Post('exports')
  requestExport(@CurrentActor() actor: Actor): Promise<DataExport> {
    return this.privacy.requestExport(actor, null);
  }

  @Get('exports/:id/file')
  async download(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return zipResponse(res, await this.privacy.download(actor, null, id, metaOf(req)));
  }

  @Get('requests')
  requests(@CurrentActor() actor: Actor): Promise<DataRequest[]> {
    return this.privacy.listForClient(actor, null);
  }

  @Post('requests')
  createRequest(@CurrentActor() actor: Actor, @Body(new ZodBody(dataRequestCreateSchema)) body: DataRequestCreate): Promise<DataRequest> {
    return this.privacy.createRequest(actor, null, body);
  }
}
