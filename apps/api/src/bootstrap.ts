import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { DOCUMENT_MAX_BYTES, DOCUMENT_MIME_TYPES } from '@sn/shared';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter';
import { ENV, Env } from './config/env';

/** Configuración común de la aplicación (servidor y pruebas). */
export function configureApp(app: INestApplication): void {
  const env = app.get<Env>(ENV);
  const express = app as NestExpressApplication;
  if (env.TRUST_PROXY) express.set('trust proxy', 1);
  express.disable('x-powered-by');
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  // Logo y documentos se suben como el cuerpo crudo de la petición (sin multipart).
  // Cada servicio revisa su propio límite y el formato real del archivo.
  express.useBodyParser('raw', { type: [...DOCUMENT_MIME_TYPES, 'text/csv'], limit: DOCUMENT_MAX_BYTES + 1024 });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = req.get('x-request-id');
    req.requestId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', req.requestId);
    next();
  });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
}
