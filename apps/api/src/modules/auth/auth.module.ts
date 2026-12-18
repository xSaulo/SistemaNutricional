import { Global, Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard } from '../../common/auth/auth.guard';
import { TokenService } from '../../common/auth/token.service';
import { TenantInterceptor } from '../../common/context/tenant.interceptor';
import { AccessService } from './access.service';
import { AccountMfaController } from './account-mfa.controller';
import { MfaService } from './mfa.service';
import { AuthTokensService } from './auth-tokens.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';
import { PasswordService } from './password.service';
import { PublicPlatformController } from './public-platform.controller';
import { PublicPlatformService } from './public-platform.service';
import { ProvisioningService } from './provisioning.service';
import { SessionsService } from './sessions.service';
import { UsersService } from './users.service';

/** Cuentas, sesiones y acceso. Registra el guard y el interceptor globales. */
@Global()
@Module({
  controllers: [AuthController, PublicPlatformController, InvitationsController, AccountMfaController],
  providers: [
    TokenService,
    UsersService,
    PasswordService,
    SessionsService,
    AuthTokensService,
    AccessService,
    AuthService,
    MfaService,
    PublicPlatformService,
    InvitationsService,
    ProvisioningService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
  ],
  exports: [TokenService, UsersService, PasswordService, SessionsService, AuthTokensService, AccessService, MfaService, ProvisioningService],
})
export class AuthModule {}
