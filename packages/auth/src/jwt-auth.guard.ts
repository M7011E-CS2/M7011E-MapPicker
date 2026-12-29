import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTH_OPTIONS, IS_PUBLIC_KEY, RABBITMQ_CONTEXT } from './auth.constants.js';
import type { AuthOptions } from './auth.module.js';
import type { AuthUser } from './auth-user.js';
import { bearerToken, TokenVerifier } from './token-verifier.js';

/**
 * Checks the Keycloak access token on every request (register it as a global guard).
 *
 * Keycloak issues the token when the user logs in; the frontend sends it as
 * `Authorization: Bearer <token>`. TokenVerifier checks the token (signature, issuer, expiry,
 * audience, subject); this guard decides what the result means for the request.
 *
 * - valid token   → request.user = { userId: sub, roles, steam64Id }, route runs
 *                   (steam64Id may be null, see below: that is not a 401, a user without a
 *                   linked Steam ID is still logged in)
 * - @Public()     → route runs without a token
 * - RabbitMQ message → runs (see below)
 * - anything else → 401
 *
 * Steam64 ID: comes from the gateway, not from the token. Traefik deletes any X-Steam64-Id sent by
 * the client, asks user-service for the caller's ID and sets the header itself. It is only read
 * in services using AuthModule.forRoot({ gatewayIdentity: true }); elsewhere it is ignored and
 * steam64Id is null. The header can be trusted because only Traefik can reach the services
 * (NetworkPolicies). The user's identity (`sub`) and roles always come from the token.
 *
 * RabbitMQ: @golevelup/nestjs-rabbitmq runs global guards on every message handler too.
 * A message has no HTTP request or token; it comes from another service over the internal
 * broker, and each listener validates its payload itself. So messages are let through.
 * Only the 'rmq' context is exempt: any other non-HTTP context (e.g. a future WebSocket
 * gateway) still goes through the token check and fails closed.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(TokenVerifier) private readonly verifier: TokenVerifier,
    @Inject(Reflector) private readonly reflector: Reflector,
    // Missing with plain `imports: [AuthModule]`, which means off.
    @Optional() @Inject(AUTH_OPTIONS) private readonly options?: AuthOptions,
  ) {}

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

    const payload = await this.verifier.verify(token);
    // The verifier already requires a subject; checking it here too tells TypeScript it is a string.
    if (!payload?.sub) throw new UnauthorizedException('Invalid or expired token');

    request.user = {
      userId: payload.sub,
      roles: realmRoles(payload),
      steam64Id: this.options?.gatewayIdentity ? steam64Id(request.headers['x-steam64-id']) : null,
    };
    return true;
  }
}

/**
 * Individual-account Steam64 IDs: 7656119 followed by 10 digits (17 digits in all).
 * Kept as a string: 17 digits do not fit exactly in a JS number.
 */
const STEAM64_ID = /^7656119\d{10}$/;

/**
 * The gateway's X-Steam64-Id header. Missing, malformed or repeated → null (never logged).
 * Node joins a repeated header into one string ("a, b"), which does not match the pattern.
 */
function steam64Id(header: unknown): string | null {
  return typeof header === 'string' && STEAM64_ID.test(header) ? header : null;
}

/** Keycloak puts realm roles in `realm_access.roles`. */
function realmRoles(payload: Record<string, unknown>): string[] {
  const roles = (payload.realm_access as { roles?: unknown } | undefined)?.roles;
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string') : [];
}
