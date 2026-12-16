import { Global, Module } from '@nestjs/common';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { CustomFieldsService } from './custom-fields.service';

@Global()
@Module({ controllers: [ClientsController], providers: [ClientsService, CustomFieldsService], exports: [ClientsService, CustomFieldsService] })
export class ClientsModule {}
