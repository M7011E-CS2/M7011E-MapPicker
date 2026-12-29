import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet } from 'jose';
import { AUTH_OPTIONS, JWT_KEY_SET } from './auth.constants.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import { TokenVerifier } from './token-verifier.js';

export interface AuthOptions {
  /**
   * true → AuthUser.steam64Id is read from the X-Steam64-Id header set by the gateway.
   * Default false: the header is ignored and steam64Id is always null.
   */
  gatewayIdentity?: boolean;
}

/**
 * Provides JwtAuthGuard, RolesGuard, TokenVerifier and Keycloak's public keys. Use it in a service's AppModule:
 *
 *   imports: [AuthModule],
 *   providers: [
 *     { provide: APP_GUARD, useExisting: JwtAuthGuard }, // first: verifies the token (401)
 *     { provide: APP_GUARD, useExisting: RolesGuard },   // then: checks @Roles (403)
 *   ],
 *
 * The keys come from Keycloak's JWKS endpoint (<issuer>/protocol/openid-connect/certs).
 * `jose` downloads them on first use, caches them, and fetches again when Keycloak
 * rotates its keys. Requires ConfigModule.forRoot({ isGlobal: true }).
 *
 * A service that needs the caller's Steam64 ID opts in:
 *
 *   imports: [AuthModule.forRoot({ gatewayIdentity: true })],
 *
 * and the GitOps repo must set `identity.enrich: true` for that service, or Traefik never adds the
 * header and steam64Id stays null. For local development, add its path to ENRICHED in
 * apps/frontend/vite.config.ts.
 */
@Module({
  providers: [
    {
      provide: JWT_KEY_SET,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const issuer = config.getOrThrow<string>('KEYCLOAK_ISSUER');
        return createRemoteJWKSet(new URL(`${issuer}/protocol/openid-connect/certs`));
      },
    },
    TokenVerifier,
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [JwtAuthGuard, RolesGuard, TokenVerifier, JWT_KEY_SET],
})
export class AuthModule {
  /** AuthModule with options. Nest adds these providers to the ones in @Module above. */
  static forRoot(options: AuthOptions = {}): DynamicModule {
    return {
      module: AuthModule,
      providers: [{ provide: AUTH_OPTIONS, useValue: options }],
    };
  }
}
