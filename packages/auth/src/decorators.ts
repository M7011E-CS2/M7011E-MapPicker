import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY } from './auth.constants.js';
import type { AuthUser } from './auth-user.js';

/**
 * Marks a route (or a whole controller) as reachable without a token.
 * AGENTS.md: only /health and /metrics may be public.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Injects the caller set by JwtAuthGuard:
 *   getMine(@CurrentUser() user: AuthUser) { ... user.userId ... }
 * Always read the user ID from here, never from the URL or the body.
 */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
