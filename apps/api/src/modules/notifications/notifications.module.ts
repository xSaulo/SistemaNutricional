import { Global, Module } from '@nestjs/common';
import { DispatchService } from './dispatch.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

/**
 * Avisos: bandeja, preferencias, dispositivos con push y el envío (que corre
 * en el trabajador). Global porque cualquier módulo puede avisar algo.
 */
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, PushService, DispatchService],
  exports: [NotificationsService, DispatchService],
})
export class NotificationsModule {}
