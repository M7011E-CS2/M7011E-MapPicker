import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, RABBITMQ_CONTEXT, ROLES_KEY } from './auth.constants.js';
import type { AuthUser } from './auth-user.js';

/**
 * Checks the roles a route requires with @Roles(...). Register it as a global guard
 * AFTER JwtAuthGuard, which verifies the token and sets request.user:
 *
 *   providers: [
 *     { provide: APP_GUARD, useExisting: JwtAuthGuard }, // 1. who are you?  → 401
 *     { provide: APP_GUARD, useExisting: RolesGuard },   // 2. are you allowed? → 403
 *   ],
 *
 * - no @Roles on the route   → any logged-in user, route runs
 * - @Roles('admin')          → user.roles must contain 'admin', else 403
 * - @Roles('user', 'admin')  → user.roles must contain at least one of them, else 403
 * - @Public() / RabbitMQ     → runs (no user to check, same as JwtAuthGuard)
 *
 * Roles are Keycloak realm roles from the signed token, so a user can't add one to
 * themselves. A role removed in Keycloak still works until the access token expires.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType<string>() === RABBITMQ_CONTEXT) return true;

    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    // @Roles on the method wins over @Roles on the controller.
    const required = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, targets);
    if (!required || required.length === 0) return true;

    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    // No user means JwtAuthGuard did not run first: fail closed instead of letting it through.
    if (!user || !required.some((role) => user.roles.includes(role))) {
      throw new ForbiddenException('Missing required role');
    }
    return true;
  }
}
