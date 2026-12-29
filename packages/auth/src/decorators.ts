import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY, ROLES_KEY } from './auth.constants.js';
import type { AuthUser } from './auth-user.js';

/**
 * Marks a route (or a whole controller) as reachable without a token.
 * AGENTS.md: only /health, /metrics and user-service's /internal/identity may be public.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Only callers with at least ONE of these Keycloak realm roles may use the route
 * (checked by RolesGuard, 403 otherwise). On a controller it covers every route in it.
 *
 *   @Roles('admin')          admins only
 *   @Roles('user', 'admin')  either role
 *   (no @Roles)              any logged-in user
 */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Injects the caller set by JwtAuthGuard:
 *   getMine(@CurrentUser() user: AuthUser) { ... user.userId ... }
 * Always read the user ID from here, never from the URL or the body.
 */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
