import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from 'jose';
import { JWT_KEY_SET } from './auth.constants.js';

/**
 * Verifies a Keycloak access token. The only place in the project that does this:
 * JwtAuthGuard uses it for every request, and a service can inject it for a route that must
 * look at the token without rejecting the request.
 *
 * It never talks to Keycloak per token: it checks the signature with Keycloak's public keys
 * (fetched once and cached by `jose`), then the issuer, the expiry, the audience (if
 * configured) and that the token has a subject.
 *
 * Config (environment):
 *   KEYCLOAK_ISSUER    required, e.g. https://keycloak.example.com/realms/mappick
 *   KEYCLOAK_AUDIENCE  optional; when set, the token's `aud` must contain it
 */
@Injectable()
export class TokenVerifier {
  private readonly logger = new Logger(TokenVerifier.name);
  private readonly issuer: string;
  private readonly audience: string | undefined;

  constructor(
    @Inject(JWT_KEY_SET) private readonly keySet: JWTVerifyGetKey,
    @Inject(ConfigService) config: ConfigService,
  ) {
    this.issuer = config.getOrThrow<string>('KEYCLOAK_ISSUER'); // fail fast if missing
    this.audience = config.get<string>('KEYCLOAK_AUDIENCE') || undefined;
  }

  /**
   * The token's payload, or null if the token is not valid. Returns null instead of throwing,
   * so each caller decides what an invalid token means (the guard answers 401).
   */
  async verify(token: string): Promise<JWTPayload | null> {
    try {
      const { payload } = await jwtVerify(token, this.keySet, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['RS256'], // Keycloak's default; never accept "none" or HMAC tokens
      });
      // `sub` is the user's identity everywhere (AGENTS.md rule 9): a token without one is useless.
      if (typeof payload.sub !== 'string' || payload.sub === '') {
        this.logger.debug('Rejected token: no subject');
        return null;
      }
      return payload;
    } catch (error) {
      // Log only the reason, never the token itself (AGENTS.md security rules).
      const reason = error instanceof errors.JOSEError ? error.code : 'unknown error';
      this.logger.debug(`Rejected token: ${reason}`);
      return null;
    }
  }
}

/** The token from an Authorization header: "Bearer abc" → "abc". Anything else → null. */
export function bearerToken(header: unknown): string | null {
  if (typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}
