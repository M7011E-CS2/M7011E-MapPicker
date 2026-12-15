import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet } from 'jose';
import { JWT_KEY_SET } from './auth.constants.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RolesGuard } from './roles.guard.js';

/**
 * Provides JwtAuthGuard, RolesGuard and Keycloak's public keys. Use it in a service's AppModule:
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
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [JwtAuthGuard, RolesGuard, JWT_KEY_SET],
})
export class AuthModule {}
