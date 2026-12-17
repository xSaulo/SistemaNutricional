import { Module } from '@nestjs/common';
import { ClientMessagesController, ConversationsController, PortalMessagesController } from './messaging.controller';
import { MessagingService } from './messaging.service';

/** Chat entre el cliente y su equipo. */
@Module({
  controllers: [ConversationsController, ClientMessagesController, PortalMessagesController],
  providers: [MessagingService],
  exports: [MessagingService],
})
export class MessagingModule {}
