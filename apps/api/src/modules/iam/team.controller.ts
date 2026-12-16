import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import {
  MemberSummary,
  RoleInput,
  roleInputSchema,
  RoleSummary,
  Specialty,
  UpdateMemberInput,
  updateMemberSchema,
} from '@sn/shared';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { TeamService } from './team.service';

const uuid = new ParseUUIDPipe({ version: undefined });

@Controller()
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @RequirePermission('members.read')
  @Get('members')
  members(@CurrentActor() actor: Actor): Promise<MemberSummary[]> {
    return this.team.listMembers(actor.orgId);
  }

  @RequirePermission('members.manage')
  @Patch('members/:id')
  updateMember(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(updateMemberSchema)) body: UpdateMemberInput): Promise<MemberSummary> {
    return this.team.updateMember(actor, id, body);
  }

  @RequirePermission('members.read')
  @Get('roles')
  roles(@CurrentActor() actor: Actor): Promise<RoleSummary[]> {
    return this.team.listRoles(actor.orgId);
  }

  @RequirePermission('roles.manage')
  @Post('roles')
  createRole(@CurrentActor() actor: Actor, @Body(new ZodBody(roleInputSchema)) body: RoleInput): Promise<RoleSummary> {
    return this.team.createRole(actor, body);
  }

  @RequirePermission('roles.manage')
  @Put('roles/:id')
  updateRole(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(roleInputSchema)) body: RoleInput): Promise<RoleSummary> {
    return this.team.updateRole(actor, id, body);
  }

  @RequirePermission('roles.manage')
  @Delete('roles/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRole(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<void> {
    await this.team.deleteRole(actor, id);
  }

  @AllowKinds('member')
  @Get('specialties')
  specialties(): Promise<Specialty[]> {
    return this.team.listSpecialties();
  }
}
