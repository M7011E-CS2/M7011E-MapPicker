import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { errors, type JWTVerifyGetKey, jwtVerify } from 'jose';
import { IS_PUBLIC_KEY, JWT_KEY_SET } from './auth.constants.js';
import type { AuthUser } from './auth-user.js';

/**
 * Checks the Keycloak access token on every request (register it as a global guard).
 *
 * Keycloak issues the token when the user logs in; the frontend sends it as
 * `Authorization: Bearer <token>`. This guard never talks to Keycloak per request: it
 * verifies the signature with Keycloak's public keys (fetched once and cached by `jose`),
 * then checks the issuer, the expiry and (if configured) the audience.
 *
 * - valid token   → request.user = { userId: sub, roles, steam64Id }, route runs
 *                   (steam64Id is null when the `steam64_id` claim is missing or malformed:
 *                   that is not a 401, a user without a linked Steam ID is still logged in)
 * - @Public()     → route runs without a token
 * - RabbitMQ message → runs (see below)
 * - anything else → 401
 *
 * RabbitMQ: @golevelup/nestjs-rabbitmq runs global guards on every message handler too.
 * A message has no HTTP request or token; it comes from another service over the internal
 * broker, and each listener validates its payload itself. So messages are let through.
 * Only the 'rmq' context is exempt: any other non-HTTP context (e.g. a future WebSocket
 * gateway) still goes through the token check and fails closed.
 *
 * Config (environment):
 *   KEYCLOAK_ISSUER    required, e.g. https://keycloak.example.com/realms/mappick
 *   KEYCLOAK_AUDIENCE  optional; when set, the token's `aud` must contain it
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly logger = new Logger(JwtAuthGuard.name);
  private readonly issuer: string;
  private readonly audience: string | undefined;

  constructor(
    @Inject(JWT_KEY_SET) private readonly keySet: JWTVerifyGetKey,
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ConfigService) config: ConfigService,
  ) {
    this.issuer = config.getOrThrow<string>('KEYCLOAK_ISSUER'); // fail fast if missing
    this.audience = config.get<string>('KEYCLOAK_AUDIENCE') || undefined;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType<string>() === RABBITMQ_CONTEXT) return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<{ headers: Record<string, unknown>; user?: AuthUser }>();
    const token = bearerToken(request.headers.authorization);
    if (!token) throw new UnauthorizedException('Missing bearer token');

    let payload;
    try {
      ({ payload } = await jwtVerify(token, this.keySet, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['RS256'], // Keycloak's default; never accept "none" or HMAC tokens
      }));
    } catch (error) {
      // Log only the reason, never the token itself (AGENTS.md security rules).
      const reason = error instanceof errors.JOSEError ? error.code : 'unknown error';
      this.logger.debug(`Rejected token: ${reason}`);
      throw new UnauthorizedException('Invalid or expired token');
    }

    if (typeof payload.sub !== 'string' || payload.sub === '') {
      throw new UnauthorizedException('Token has no subject');
    }
    request.user = { userId: payload.sub, roles: realmRoles(payload), steam64Id: steam64Id(payload) };
    return true;
  }
}

/** ExecutionContext type that @golevelup/nestjs-rabbitmq gives message handlers. */
const RABBITMQ_CONTEXT = 'rmq';

/** "Bearer abc" → "abc". Anything else → null. */
function bearerToken(header: unknown): string | null {
  if (typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/**
 * Individual-account Steam64 IDs: 7656119 followed by 10 digits (17 digits in all).
 * Kept as a string: 17 digits do not fit exactly in a JS number.
 */
const STEAM64_ID = /^7656119\d{10}$/;

/** The custom `steam64_id` claim. Missing or not a valid Steam64 ID → null (never logged). */
function steam64Id(payload: Record<string, unknown>): string | null {
  const claim = payload.steam64_id;
  return typeof claim === 'string' && STEAM64_ID.test(claim) ? claim : null;
}

/** Keycloak puts realm roles in `realm_access.roles`. */
function realmRoles(payload: Record<string, unknown>): string[] {
  const roles = (payload.realm_access as { roles?: unknown } | undefined)?.roles;
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string') : [];
}
