import { Module } from '@nestjs/common';
import { ENV } from '../../../config/env';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { gatewayFrom, PAYMENT_GATEWAY } from './payment-gateway';

/** Cobro de la mensualidad (D129 a D134). Parte de la plataforma: escribe con sn_system. */
@Module({
  controllers: [BillingController],
  providers: [BillingService, { provide: PAYMENT_GATEWAY, useFactory: gatewayFrom, inject: [ENV] }],
  exports: [BillingService],
})
export class BillingModule {}
