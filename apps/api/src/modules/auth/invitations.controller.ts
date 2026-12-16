import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AcceptInvitationInput,
  acceptInvitationSchema,
  InvitationInfo,
  InviteMemberInput,
  inviteMemberSchema,
  SessionInfo,
} from '@sn/shared';
import type { Request, Response } from 'express';
import { setSessionCookies } from '../../common/auth/cookies';
import { CurrentActor, Public, RequirePermission } from '../../common/auth/decorators';
import { TokenService } from '../../common/auth/token.service';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ENV, Env } from '../../config/env';
import { ClientsService } from '../clients/clients.service';
import { InvitationsService } from './invitations.service';

const uuid = new ParseUUIDPipe();

/** Invitaciones al equipo y al portal, y su aceptación. */
@Controller()
export class InvitationsController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly invitations: InvitationsService,
    private readonly clients: ClientsService,
    private readonly tokens: TokenService,
  ) {}

  @RequirePermission('members.manage')
  @Post('members/invitations')
  invite(@CurrentActor() actor: Actor, @Body(new ZodBody(inviteMemberSchema)) body: InviteMemberInput): Promise<{ membershipId: string }> {
    return this.invitations.inviteMember(actor, body);
  }

  @RequirePermission('members.manage')
  @Post('members/:id/resend-invitation')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resend(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<void> {
    await this.invitations.resendMemberInvitation(actor, id);
  }

  @RequirePermission('clients.write')
  @Post('clients/:id/portal-invitation')
  @HttpCode(HttpStatus.NO_CONTENT)
  async inviteClient(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<void> {
    await this.clients.assertAccess(actor, id); // "mis clientes": no se invita a quien no se ve
    await this.invitations.inviteClient(actor, id);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('auth/invitation')
  peek(@Query('token') token: string | undefined, @Req() req: Request): Promise<InvitationInfo> {
    if (!token || token.length < 20 || token.length > 200) throw ApiError.notFound('La invitación no sirve o ya venció.');
    return this.invitations.peek(token, req.hostname);
  }

  /** Acepta la invitación. Si la persona eligió contraseña, queda con la sesión iniciada. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('auth/accept-invitation')
  @HttpCode(HttpStatus.OK)
  async accept(
    @Body(new ZodBody(acceptInvitationSchema)) body: AcceptInvitationInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ session: SessionInfo | null }> {
    const { session } = await this.invitations.accept(body.token, body.password, {
      hostname: req.hostname,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
      requestId: req.requestId,
    });
    if (!session) return { session: null };
    setSessionCookies(res, {
      access: session.accessToken,
      accessTtlSeconds: this.tokens.accessTtlSeconds,
      refresh: session.refreshToken,
      refreshExpiresAt: session.refreshExpiresAt,
      secure: this.env.COOKIE_SECURE,
    });
    return { session: session.info };
  }
}
