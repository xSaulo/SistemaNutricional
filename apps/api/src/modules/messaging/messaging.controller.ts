import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  ChatMessage,
  ConversationsQuery,
  conversationsQuerySchema,
  ConversationSummary,
  MessageInput,
  messageInputSchema,
  MessagePage,
  MessageReadInput,
  messageReadSchema,
  MessagesQuery,
  messagesQuerySchema,
  Page,
  UnreadMessages,
} from '@sn/shared';
import type { Request } from 'express';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { MessagingService } from './messaging.service';

const uuid = new ParseUUIDPipe();

/** Lista de chats del equipo y cuántos hay sin leer. */
@AllowKinds('member')
@RequirePermission('messages.manage')
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(conversationsQuerySchema)) query: ConversationsQuery): Promise<Page<ConversationSummary>> {
    return this.messaging.conversations(actor, query);
  }

  @Get('unread')
  async unread(@CurrentActor() actor: Actor): Promise<UnreadMessages> {
    return { count: await this.messaging.teamUnread(actor) };
  }
}

/** El chat de un cliente, desde su ficha o la lista de chats. */
@AllowKinds('member')
@RequirePermission('messages.manage')
@Controller('clients/:clientId/messages')
export class ClientMessagesController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  list(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(messagesQuerySchema)) query: MessagesQuery,
    @Req() req: Request,
  ): Promise<MessagePage> {
    return this.messaging.teamMessages(actor, clientId, query, { ip: req.ip, userAgent: req.get('user-agent') ?? undefined, requestId: req.requestId });
  }

  @Post()
  send(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Body(new ZodBody(messageInputSchema)) body: MessageInput): Promise<ChatMessage> {
    return this.messaging.teamSend(actor, clientId, body.body);
  }

  @HttpCode(204)
  @Post('read')
  read(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Body(new ZodBody(messageReadSchema)) body: MessageReadInput): Promise<void> {
    return this.messaging.teamMarkRead(actor, clientId, body.upTo);
  }
}

/** El chat del cliente con su equipo, en el portal. */
@AllowKinds('client')
@Controller('portal/messages')
export class PortalMessagesController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(messagesQuerySchema)) query: MessagesQuery): Promise<MessagePage> {
    return this.messaging.portalMessages(actor, query);
  }

  @Get('unread')
  async unread(@CurrentActor() actor: Actor): Promise<UnreadMessages> {
    return { count: await this.messaging.portalUnread(actor) };
  }

  @Post()
  send(@CurrentActor() actor: Actor, @Body(new ZodBody(messageInputSchema)) body: MessageInput): Promise<ChatMessage> {
    return this.messaging.portalSend(actor, body.body);
  }

  @HttpCode(204)
  @Post('read')
  read(@CurrentActor() actor: Actor, @Body(new ZodBody(messageReadSchema)) body: MessageReadInput): Promise<void> {
    return this.messaging.portalMarkRead(actor, body.upTo);
  }
}
