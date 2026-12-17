import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ReminderCreate, reminderCreateSchema, ReminderList, ReminderUpdate, reminderUpdateSchema } from '@sn/shared';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { RemindersService } from './reminders.service';

const uuid = new ParseUUIDPipe();

/** Los recordatorios del cliente en su portal. Siempre sobre el cliente de la sesión. */
@AllowKinds('client')
@Controller('portal/reminders')
export class PortalRemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Get()
  list(@CurrentActor() actor: Actor): Promise<ReminderList> {
    return this.reminders.listForClient(actor);
  }

  @Post()
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(reminderCreateSchema)) body: ReminderCreate): Promise<ReminderList> {
    return this.reminders.create(actor, null, body);
  }

  @Patch(':id')
  update(
    @CurrentActor() actor: Actor,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(reminderUpdateSchema)) body: ReminderUpdate,
  ): Promise<ReminderList> {
    return this.reminders.update(actor, null, id, body);
  }

  @Delete(':id')
  remove(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<ReminderList> {
    return this.reminders.remove(actor, null, id);
  }
}

/** Los recordatorios de un cliente, vistos y ajustados por su equipo. */
@RequirePermission('reminders.manage')
@Controller('clients/:clientId/reminders')
export class ClientRemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Get()
  list(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<ReminderList> {
    return this.reminders.listForMember(actor, clientId);
  }

  @Post()
  create(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Body(new ZodBody(reminderCreateSchema)) body: ReminderCreate,
  ): Promise<ReminderList> {
    return this.reminders.create(actor, clientId, body);
  }

  @Patch(':id')
  update(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(reminderUpdateSchema)) body: ReminderUpdate,
  ): Promise<ReminderList> {
    return this.reminders.update(actor, clientId, id, body);
  }

  @Delete(':id')
  remove(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<ReminderList> {
    return this.reminders.remove(actor, clientId, id);
  }
}
