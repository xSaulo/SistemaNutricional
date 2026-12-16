import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiError } from '../http/api-error';
import { ACCESS_COOKIE } from './cookies';
import { IS_PUBLIC } from './decorators';
import { TokenService } from './token.service';

/**
 * Exige un token de acceso válido salvo en rutas @Public(). El token llega en
 * la cookie sn_at (navegador) o en Authorization: Bearer (otros clientes).
 * Aquí no se consulta la base: el interceptor de organización verifica en
 * cada petición que el miembro o cliente siga activo.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    const token = bearer ?? (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
    if (!token) throw ApiError.unauthenticated('Ingresá para continuar.');

    const claims = await this.tokens.verifyAccess(token);
    if (!claims) throw ApiError.unauthenticated();
    req.auth = claims;
    return true;
  }
}
