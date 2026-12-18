import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { BillingOverview, ChoosePlanInput, choosePlanSchema, ReportPaymentInput, reportPaymentSchema } from '@sn/shared';
import { AllowKinds, AllowRestricted, CurrentActor, RequirePermission } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { ZodBody } from '../../../common/http/zod-body.pipe';
import { BillingService } from './billing.service';

/**
 * «Configuración › Plan y pagos». Abierta aunque la prueba haya vencido o la
 * organización esté suspendida por falta de pago: es la salida (D132).
 */
@AllowKinds('member')
@RequirePermission('billing.manage')
@AllowRestricted()
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  overview(@CurrentActor() actor: Actor): Promise<BillingOverview> {
    return this.billing.overview(actor);
  }

  @Post('plan')
  choosePlan(@CurrentActor() actor: Actor, @Body(new ZodBody(choosePlanSchema)) body: ChoosePlanInput): Promise<BillingOverview> {
    return this.billing.choosePlan(actor, body.planCode);
  }

  @Post('invoices/:id/payments')
  reportPayment(
    @CurrentActor() actor: Actor,
    @Param('id', new ParseUUIDPipe()) invoiceId: string,
    @Body(new ZodBody(reportPaymentSchema)) body: ReportPaymentInput,
  ): Promise<BillingOverview> {
    return this.billing.reportPayment(actor, invoiceId, body);
  }
}
