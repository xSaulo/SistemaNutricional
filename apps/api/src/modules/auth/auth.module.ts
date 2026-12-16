import { Global, Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard } from '../../common/auth/auth.guard';
import { TokenService } from '../../common/auth/token.service';
import { TenantInterceptor } from '../../common/context/tenant.interceptor';
import { AccessService } from './access.service';
import { AuthTokensService } from './auth-tokens.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';
import { SignupController } from './signup.controller';
import { SignupService } from './signup.service';
import { PasswordService } from './password.service';
import { SessionsService } from './sessions.service';
import { UsersService } from './users.service';

/** Cuentas, sesiones y acceso. Registra el guard y el interceptor globales. */
@Global()
@Module({
  controllers: [AuthController, SignupController, InvitationsController],
  providers: [
    TokenService,
    UsersService,
    PasswordService,
    SessionsService,
    AuthTokensService,
    AccessService,
    AuthService,
    SignupService,
    InvitationsService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
  ],
  exports: [TokenService, UsersService, PasswordService, SessionsService, AuthTokensService, AccessService],
})
export class AuthModule {}
