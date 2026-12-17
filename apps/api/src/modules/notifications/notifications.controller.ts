import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  AppNotification,
  NotificationPreference,
  NotificationPreferencesInput,
  notificationPreferencesSchema,
  NotificationsQuery,
  notificationsQuerySchema,
  Page,
  PushConfig,
  PushSubscriptionInput,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
} from '@sn/shared';
import { CurrentActor } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { NotificationsService } from './notifications.service';

const uuid = new ParseUUIDPipe();

/**
 * Bandeja de avisos, preferencias y dispositivos con push. Sirve igual al
 * equipo y al cliente: todo es sobre la cuenta de la sesión.
 */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  inbox(@CurrentActor() actor: Actor, @Query(new ZodBody(notificationsQuerySchema)) query: NotificationsQuery): Promise<Page<AppNotification>> {
    return this.notifications.inbox(actor, query);
  }

  @Get('unread-count')
  async unreadCount(@CurrentActor() actor: Actor): Promise<{ count: number }> {
    return { count: await this.notifications.unreadCount(actor) };
  }

  @HttpCode(204)
  @Post('read-all')
  markAllRead(@CurrentActor() actor: Actor): Promise<void> {
    return this.notifications.markAllRead(actor);
  }

  @HttpCode(204)
  @Post(':id/read')
  markRead(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<void> {
    return this.notifications.markRead(actor, id);
  }

  @Get('preferences')
  preferences(@CurrentActor() actor: Actor): Promise<NotificationPreference[]> {
    return this.notifications.preferences(actor);
  }

  @Put('preferences')
  savePreferences(
    @CurrentActor() actor: Actor,
    @Body(new ZodBody(notificationPreferencesSchema)) body: NotificationPreferencesInput,
  ): Promise<NotificationPreference[]> {
    return this.notifications.savePreferences(actor, body);
  }

  @Get('push')
  pushConfig(): PushConfig {
    return this.notifications.pushConfig();
  }

  @HttpCode(204)
  @Post('push/subscriptions')
  subscribe(
    @CurrentActor() actor: Actor,
    @Body(new ZodBody(pushSubscriptionSchema)) body: PushSubscriptionInput,
    @Headers('user-agent') userAgent: string | undefined,
  ): Promise<void> {
    return this.notifications.subscribe(actor, body, userAgent?.slice(0, 300) ?? null);
  }

  @HttpCode(204)
  @Post('push/unsubscribe')
  unsubscribe(@CurrentActor() actor: Actor, @Body(new ZodBody(pushUnsubscribeSchema)) body: { endpoint: string }): Promise<void> {
    return this.notifications.unsubscribe(actor, body.endpoint);
  }
}
