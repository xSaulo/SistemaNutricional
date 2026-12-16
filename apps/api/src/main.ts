import 'reflect-metadata';
import { loadEnvFile } from './database/scripts/load-env-file';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { ENV, Env } from './config/env';

async function main(): Promise<void> {
  loadEnvFile();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  configureApp(app);
  const env = app.get<Env>(ENV);
  await app.listen(env.PORT);
  new Logger('API').log(`Escuchando en el puerto ${env.PORT} (${env.DEPLOYMENT_MODE})`);
}

void main();
