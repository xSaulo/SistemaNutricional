import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CryptoModule } from './common/crypto/crypto.module';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { ChecklistModule } from './modules/checklist/checklist.module';
import { ClientsModule } from './modules/clients/clients.module';
import { HealthController } from './modules/health/health.controller';
import { IamModule } from './modules/iam/iam.module';
import { MailModule } from './modules/mail/mail.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { DeviceReportsModule } from './modules/device-reports/device-reports.module';
import { SiteModule } from './modules/site/site.module';
import { AiModule } from './modules/ai/ai.module';
import { PhotosModule } from './modules/photos/photos.module';
import { MeasurementsModule } from './modules/measurements/measurements.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { NutritionModule } from './modules/nutrition/nutrition.module';
import { PlatformModule } from './modules/platform/platform.module';
import { QuestionnairesModule } from './modules/questionnaires/questionnaires.module';
import { RecordsModule } from './modules/records/records.module';
import { RemindersModule } from './modules/reminders/reminders.module';
import { ReportsModule } from './modules/reports/reports.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { LearningModule } from './modules/learning/learning.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { StorageModule } from './modules/storage/storage.module';
import { TrainingModule } from './modules/training/training.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { ActivityModule } from './modules/activity/activity.module';

@Module({
  imports: [
    // Límite general por IP; las rutas de acceso tienen uno más estricto.
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      skipIf: () => process.env.THROTTLE_DISABLED === 'true',
    }),
    ConfigModule,
    DatabaseModule,
    CryptoModule,
    AuditModule,
    MailModule,
    StorageModule,
    PlatformModule,
    NotificationsModule,
    IamModule,
    ClientsModule,
    RecordsModule,
    MeasurementsModule,
    NutritionModule,
    TrainingModule,
    ChecklistModule,
    QuestionnairesModule,
    RemindersModule,
    ReportsModule,
    OnboardingModule,
    ActivityModule,
    AppointmentsModule,
    LearningModule,
    MessagingModule,
    PhotosModule,
    DeviceReportsModule,
    SiteModule,
    AiModule,
    PrivacyModule,
    AuthModule,
  ],
  controllers: [HealthController],
  // El límite de intentos va antes que la autenticación.
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
