import { CallHandler, ExecutionContext, HttpStatus, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES, Permission, SessionKind } from '@sn/shared';
import type { Request } from 'express';
import { from, lastValueFrom, Observable } from 'rxjs';
import { DatabaseService } from '../../database/database.service';
import { AccessService } from '../../modules/auth/access.service';
import { ALLOW_RESTRICTED, ALLOWED_KINDS, IS_PUBLIC, NO_TENANT_TX, REQUIRED_PERMISSIONS } from '../auth/decorators';
import { ApiError } from '../http/api-error';
import type { Actor } from './request-context';


/**
 * Para toda ruta con sesión: abre una transacción con el contexto de la
 * organización (RLS), verifica que la persona siga teniendo acceso, revisa el
 * perfil y los permisos que pide la ruta, y corre el controlador dentro de esa
 * transacción. Si el controlador falla, la transacción se deshace entera.
 */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
    private readonly access: AccessService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const targets = [context.getHandler(), context.getClass()];
    const req = context.switchToHttp().getRequest<Request>();
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return next.handle();
    if (this.reflector.getAllAndOverride<boolean>(NO_TENANT_TX, targets)) return next.handle();
    const claims = req.auth;
    if (!claims) throw ApiError.unauthenticated();

    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(REQUIRED_PERMISSIONS, targets) ?? [];
    const allowedKinds =
      this.reflector.getAllAndOverride<SessionKind[] | undefined>(ALLOWED_KINDS, targets) ??
      (required.length ? (['member'] as SessionKind[]) : undefined);
    const allowRestricted = this.reflector.getAllAndOverride<boolean>(ALLOW_RESTRICTED, targets) ?? false;

    const ctx = {
      orgId: claims.orgId,
      userId: claims.userId,
      clientId: claims.kind === 'client' ? claims.clientId : null,
    };

    return from(
      this.db.asTenant(ctx, async () => {
        const grant = await this.access.evaluate(claims.userId, claims.orgId, {
          only: claims.kind,
          membershipId: claims.membershipId,
          clientId: claims.clientId,
        });
        // Organización detenida: solo «Plan y pagos» (y la sesión misma) para quien puede pagar (D132).
        const stopped = typeof grant === 'string' ? grant : allowRestricted ? null : (grant.restricted ?? null);
        if (stopped === 'suspended') {
          throw new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.ORGANIZATION_SUSPENDED, 'El acceso a esta organización está suspendido.');
        }
        if (stopped === 'trial_expired') {
          throw new ApiError(HttpStatus.FORBIDDEN, ERROR_CODES.TRIAL_EXPIRED, 'La prueba gratis de esta organización terminó.');
        }
        if (typeof grant === 'string' || !grant.availableKinds.includes(claims.kind)) {
          throw ApiError.unauthenticated('Tu acceso cambió. Volvé a ingresar.');
        }

        const actor: Actor = {
          ...claims,
          roleKey: claims.kind === 'member' ? (grant.membership?.roleKey ?? null) : null,
          permissions: new Set(claims.kind === 'member' ? (grant.membership?.permissions ?? []) : []),
        };
        if (allowedKinds && !allowedKinds.includes(actor.kind)) throw ApiError.forbidden();
        for (const p of required) if (!actor.permissions.has(p)) throw ApiError.forbidden();
        req.actor = actor;
        req.accessGrant = grant;

        return lastValueFrom(next.handle(), { defaultValue: undefined });
      }),
    );
  }
}
