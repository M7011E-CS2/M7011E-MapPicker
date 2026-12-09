/**
 * Injection token for the set of public keys used to check token signatures.
 * In production: Keycloak's JWKS endpoint (see AuthModule). In tests: a local key set.
 */
export const JWT_KEY_SET = Symbol('JWT_KEY_SET');

/** Metadata key set by @Public(). */
export const IS_PUBLIC_KEY = 'auth:isPublic';
