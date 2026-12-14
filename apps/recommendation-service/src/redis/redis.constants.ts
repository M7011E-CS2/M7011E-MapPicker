/** Injection token for the shared ioredis client (a class can't be used as token for a factory value). */
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
