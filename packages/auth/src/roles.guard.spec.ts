import { Controller, type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from './auth-user.js';
import { Public, Roles } from './decorators.js';
import { RolesGuard } from './roles.guard.js';

/**
 * Uses the real Reflector and real decorators on small test classes, so the tests check
 * the same metadata lookup that runs in the app (method @Roles wins over class @Roles).
 */
class Routes {
  open() {}
  @Roles('admin') adminOnly() {}
  @Roles('user', 'admin') userOrAdmin() {}
  @Public() @Roles('admin') publicRoute() {}
}

@Roles('admin')
@Controller()
class AdminController {
  anything() {}
  @Roles('user') userOverride() {}
}

const guard = new RolesGuard(new Reflector());

function context(
  target: object,
  handler: (...args: never[]) => unknown,
  user: AuthUser | undefined,
  type = 'http',
): ExecutionContext {
  return {
    getType: () => type,
    getHandler: () => handler,
    getClass: () => target.constructor,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

const asUser = (...roles: string[]): AuthUser => ({ userId: 'user-1', roles, steam64Id: null });
const routes = new Routes();
const admin = new AdminController();

describe('RolesGuard', () => {
  it('lets any logged-in user through when the route has no @Roles', () => {
    expect(guard.canActivate(context(routes, routes.open, asUser()))).toBe(true);
  });

  it('lets an admin use an admin-only route', () => {
    expect(guard.canActivate(context(routes, routes.adminOnly, asUser('user', 'admin')))).toBe(true);
  });

  it('rejects a normal user on an admin-only route with 403', () => {
    expect(() => guard.canActivate(context(routes, routes.adminOnly, asUser('user')))).toThrow(ForbiddenException);
  });

  it('rejects a user with no roles with 403', () => {
    expect(() => guard.canActivate(context(routes, routes.adminOnly, asUser()))).toThrow(ForbiddenException);
  });

  it('treats several roles as "at least one of"', () => {
    expect(guard.canActivate(context(routes, routes.userOrAdmin, asUser('user')))).toBe(true);
    expect(guard.canActivate(context(routes, routes.userOrAdmin, asUser('admin')))).toBe(true);
    expect(() => guard.canActivate(context(routes, routes.userOrAdmin, asUser('other')))).toThrow(ForbiddenException);
  });

  it('compares role names exactly (case-sensitive)', () => {
    expect(() => guard.canActivate(context(routes, routes.adminOnly, asUser('Admin')))).toThrow(ForbiddenException);
  });

  it('applies @Roles on a controller to every route in it', () => {
    expect(() => guard.canActivate(context(admin, admin.anything, asUser('user')))).toThrow(ForbiddenException);
    expect(guard.canActivate(context(admin, admin.anything, asUser('admin')))).toBe(true);
  });

  it('lets @Roles on a method override the controller', () => {
    expect(guard.canActivate(context(admin, admin.userOverride, asUser('user')))).toBe(true);
  });

  it('fails closed with 403 when no user was set (JwtAuthGuard did not run first)', () => {
    expect(() => guard.canActivate(context(routes, routes.adminOnly, undefined))).toThrow(ForbiddenException);
  });

  it('lets @Public() routes and RabbitMQ messages through without a user', () => {
    expect(guard.canActivate(context(routes, routes.publicRoute, undefined))).toBe(true);
    expect(guard.canActivate(context(routes, routes.adminOnly, undefined, 'rmq'))).toBe(true);
  });
});
