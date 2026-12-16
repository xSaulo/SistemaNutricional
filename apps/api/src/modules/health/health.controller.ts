import { Controller, Get } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Public } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  /** Para el balanceador: responde si la API y la base están arriba. */
  @Public()
  @Get()
  async check(): Promise<{ status: 'ok' }> {
    await this.db.asSystem(() => this.db.tx().execute(sql`select 1`));
    return { status: 'ok' };
  }
}
