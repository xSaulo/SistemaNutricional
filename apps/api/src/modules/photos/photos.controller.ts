import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { PhotoPage, PhotosQuery, photosQuerySchema, PhotoUploadQuery, photoUploadQuerySchema, ProgressPhoto } from '@sn/shared';
import type { Request, Response } from 'express';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { PhotosService } from './photos.service';

const uuid = new ParseUUIDPipe();

/** Las fotos son datos de salud: el navegador no las guarda en caché. */
function sendPhoto(res: Response, file: { body: Buffer; mimeType: string }): StreamableFile {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  return new StreamableFile(file.body, { type: file.mimeType, length: file.body.length, disposition: 'inline' });
}

/** Fotos de progreso de un cliente, desde su ficha. */
@AllowKinds('member')
@Controller('clients/:clientId/photos')
export class ClientPhotosController {
  constructor(private readonly photos: PhotosService) {}

  @RequirePermission('photos.read')
  @Get()
  list(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(photosQuerySchema)) query: PhotosQuery,
    @Req() req: Request,
  ): Promise<PhotoPage> {
    return this.photos.teamList(actor, clientId, query, { ip: req.ip, userAgent: req.get('user-agent') ?? undefined, requestId: req.requestId });
  }

  /** El cuerpo es la imagen tal cual; la fecha y la pose van en la dirección. */
  @RequirePermission('photos.manage')
  @Post()
  upload(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(photoUploadQuerySchema)) query: PhotoUploadQuery,
    @Req() req: Request,
  ): Promise<ProgressPhoto> {
    return this.photos.teamUpload(actor, clientId, query, req.body);
  }

  @RequirePermission('photos.read')
  @Get(':id/file')
  async file(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return sendPhoto(res, await this.photos.teamFile(actor, clientId, id));
  }

  @RequirePermission('photos.manage')
  @Delete(':id')
  @HttpCode(204)
  async retire(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<void> {
    await this.photos.teamRetire(actor, clientId, id);
  }
}

/** Las fotos del cliente, en el portal. */
@AllowKinds('client')
@Controller('portal/photos')
export class PortalPhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(photosQuerySchema)) query: PhotosQuery): Promise<PhotoPage> {
    return this.photos.portalList(actor, query);
  }

  @Post()
  upload(@CurrentActor() actor: Actor, @Query(new ZodBody(photoUploadQuerySchema)) query: PhotoUploadQuery, @Req() req: Request): Promise<ProgressPhoto> {
    return this.photos.portalUpload(actor, query, req.body);
  }

  @Get(':id/file')
  async file(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendPhoto(res, await this.photos.portalFile(actor, id));
  }

  @Delete(':id')
  @HttpCode(204)
  async retire(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<void> {
    await this.photos.portalRetire(actor, id);
  }
}
