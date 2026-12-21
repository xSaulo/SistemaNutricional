import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { type ClientListQuery, clientListQuerySchema, type ClientOnboarding, type ClientOnboardingRow, type Page } from '@sn/shared';
import { CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { OnboardingService } from './onboarding.service';

const uuid = new ParseUUIDPipe();

/** Arranque del cliente (D144): pasos para dejar su plan en marcha. */
@Controller()
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @RequirePermission('clients.read')
  @Get('onboarding/clients')
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(clientListQuerySchema)) query: ClientListQuery): Promise<Page<ClientOnboardingRow>> {
    return this.onboarding.list(actor, query);
  }

  @RequirePermission('clients.read')
  @Get('clients/:clientId/onboarding')
  forClient(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<ClientOnboarding> {
    return this.onboarding.forClient(actor, clientId);
  }
}
