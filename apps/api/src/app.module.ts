import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { ClientsModule } from './modules/clients/clients.module';
import { HealthController } from './modules/health/health.controller';
import { IamModule } from './modules/iam/iam.module';
import { MailModule } from './modules/mail/mail.module';
import { PlatformModule } from './modules/platform/platform.module';
import { StorageModule } from './modules/storage/storage.module';

@Module({
  imports: [
    // Límite general por IP; las rutas de acceso tienen uno más estricto.
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      skipIf: () => process.env.THROTTLE_DISABLED === 'true',
    }),
    ConfigModule,
    DatabaseModule,
    AuditModule,
    MailModule,
    StorageModule,
    PlatformModule,
    IamModule,
    ClientsModule,
    AuthModule,
  ],
  controllers: [HealthController],
  // El límite de intentos va antes que la autenticación.
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
