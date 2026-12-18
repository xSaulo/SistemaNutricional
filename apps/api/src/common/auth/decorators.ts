import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission, SessionKind } from '@sn/shared';
import type { Request } from 'express';
import type { Actor } from '../context/request-context';

export const IS_PUBLIC = 'sn:isPublic';
export const REQUIRED_PERMISSIONS = 'sn:requiredPermissions';
export const ALLOWED_KINDS = 'sn:allowedKinds';

/** La ruta no pide sesión (acceso, recuperación, marca pública). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * La ruta exige estos permisos (todos). Implica que quien entra es un
 * miembro del equipo, no un cliente.
 */
export const RequirePermission = (...permissions: Permission[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

/** Qué perfiles pueden usar la ruta. Sin decorador: cualquiera con sesión. */
export const AllowKinds = (...kinds: SessionKind[]) => SetMetadata(ALLOWED_KINDS, kinds);

/** El actor verificado de la petición (miembro o cliente). */
export const CurrentActor = createParamDecorator((_: unknown, ctx: ExecutionContext): Actor => {
  const req = ctx.switchToHttp().getRequest<Request>();
  if (!req.actor) throw new Error('CurrentActor usado en una ruta pública.');
  return req.actor;
});

/**
 * La ruta tiene sesión pero maneja su propia transacción de sistema
 * (por ejemplo, cambiar de perfil toca las sesiones, que sn_app no ve).
 */
export const NO_TENANT_TX = 'sn:noTenantTx';
export const NoTenantTransaction = () => SetMetadata(NO_TENANT_TX, true);

/**
 * La ruta sirve aunque la organización esté detenida por la prueba o por
 * falta de pago, para que el dueño pueda ponerse al día (D132). Sin este
 * decorador, una sesión así recibe el mismo error de siempre.
 */
export const ALLOW_RESTRICTED = 'sn:allowRestricted';
export const AllowRestricted = () => SetMetadata(ALLOW_RESTRICTED, true);
