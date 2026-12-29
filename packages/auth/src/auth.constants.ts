/**
 * Injection token for the set of public keys used to check token signatures.
 * In production: Keycloak's JWKS endpoint (see AuthModule). In tests: a local key set.
 */
export const JWT_KEY_SET = Symbol('JWT_KEY_SET');

/** Injection token for AuthOptions. Only provided by AuthModule.forRoot(); missing means all off. */
export const AUTH_OPTIONS = Symbol('AUTH_OPTIONS');

/** Metadata key set by @Public(). */
export const IS_PUBLIC_KEY = 'auth:isPublic';

/** Metadata key set by @Roles(). */
export const ROLES_KEY = 'auth:roles';

/** ExecutionContext type that @golevelup/nestjs-rabbitmq gives message handlers. */
export const RABBITMQ_CONTEXT = 'rmq';
