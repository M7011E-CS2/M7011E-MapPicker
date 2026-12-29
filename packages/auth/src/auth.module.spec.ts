import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AUTH_OPTIONS } from './auth.constants.js';
import { AuthModule } from './auth.module.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { TokenVerifier } from './token-verifier.js';

const config = ConfigModule.forRoot({
  isGlobal: true,
  ignoreEnvFile: true,
  load: [() => ({ KEYCLOAK_ISSUER: 'https://keycloak.test/realms/mappick' })],
});

@Module({ imports: [config, AuthModule] })
class PlainApp {}

@Module({ imports: [config, AuthModule.forRoot({ gatewayIdentity: true })] })
class OptedInApp {}

/** Starts Nest's real dependency injection, so a missing provider or wrong token fails here. */
describe('AuthModule', () => {
  it('plain import: the guard and verifier resolve without options', async () => {
    const app = await NestFactory.createApplicationContext(PlainApp, { logger: false });
    expect(app.get(JwtAuthGuard, { strict: false })).toBeInstanceOf(JwtAuthGuard);
    expect(app.get(TokenVerifier, { strict: false })).toBeInstanceOf(TokenVerifier);
    expect(() => app.get(AUTH_OPTIONS, { strict: false })).toThrow();
    await app.close();
  });

  it('forRoot: adds the options to the same providers', async () => {
    const app = await NestFactory.createApplicationContext(OptedInApp, { logger: false });
    expect(app.get(JwtAuthGuard, { strict: false })).toBeInstanceOf(JwtAuthGuard);
    expect(app.get(AUTH_OPTIONS, { strict: false })).toEqual({ gatewayIdentity: true });
    await app.close();
  });
});
