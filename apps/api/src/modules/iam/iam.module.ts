import { Global, Module } from '@nestjs/common';
import { IamService } from './iam.service';
import { TeamController } from './team.controller';
import { TeamService } from './team.service';

@Global()
@Module({ controllers: [TeamController], providers: [IamService, TeamService], exports: [IamService, TeamService] })
export class IamModule {}
