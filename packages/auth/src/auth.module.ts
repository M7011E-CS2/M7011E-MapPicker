import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet } from 'jose';
import { JWT_KEY_SET } from './auth.constants.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

/**
 * Provides JwtAuthGuard and Keycloak's public keys. Use it in a service's AppModule:
 *
 *   imports: [AuthModule],
 *   providers: [{ provide: APP_GUARD, useExisting: JwtAuthGuard }],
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
  ],
  exports: [JwtAuthGuard, JWT_KEY_SET],
})
export class AuthModule {}
