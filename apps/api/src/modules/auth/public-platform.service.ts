import { Inject, Injectable } from '@nestjs/common';
import type { PlatformInfo } from '@sn/shared';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { organizations } from '../../database/schema';
import { AuthTokensService } from './auth-tokens.service';
import { UsersService } from './users.service';

/**
 * Lo público de la plataforma fuera de una organización. No hay registro
 * público (D142): cada organización la monta el proveedor con la herramienta
 * `plataforma` (D140).
 */
@Injectable()
export class PublicPlatformService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly authTokens: AuthTokensService,
    private readonly users: UsersService,
  ) {}

  /**
   * Si la dirección es la de la plataforma. En una instalación independiente
   * lo es mientras no exista su organización.
   */
  async platformInfo(hostname: string | undefined): Promise<PlatformInfo> {
    if (this.env.DEPLOYMENT_MODE === 'standalone') {
      const [any] = await this.db.asSystem((tx) => tx.select({ id: organizations.id }).from(organizations).limit(1));
      return { isPlatformHost: !any };
    }
    const platformHost = new URL(this.env.PLATFORM_WEB_URL).hostname.toLowerCase();
    return { isPlatformHost: (hostname ?? '').toLowerCase() === platformHost };
  }

  /** Confirma el correo con un enlace de confirmación que todavía no venció (de los registros anteriores a D142). */
  async verifyEmail(token: string): Promise<boolean> {
    return this.db.asSystem(async () => {
      const owner = await this.authTokens.consume(token, 'email_verification');
      if (!owner) return false;
      await this.users.markEmailVerified(owner.userId);
      return true;
    });
  }
}
