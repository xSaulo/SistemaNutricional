import { Module } from '@nestjs/common';
import { ENV, Env } from '../../config/env';
import { RecordsModule } from '../records/records.module';
import { ReportsModule } from '../reports/reports.module';
import { AI_PROVIDER, AiProvider } from './ai-provider';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AnthropicProvider } from './anthropic.provider';
import { MemoryAiProvider } from './memory.provider';

/** El proveedor sale de AI_PROVIDER: apagado (null), Claude o el de pruebas. */
function providerFrom(env: Env): AiProvider | null {
  if (env.AI_PROVIDER === 'anthropic') return new AnthropicProvider(env.AI_MODEL, env.AI_EFFORT);
  if (env.AI_PROVIDER === 'memory') return new MemoryAiProvider();
  return null;
}

@Module({
  imports: [RecordsModule, ReportsModule],
  controllers: [AiController],
  providers: [AiService, { provide: AI_PROVIDER, useFactory: providerFrom, inject: [ENV] }],
  exports: [AiService],
})
export class AiModule {}
