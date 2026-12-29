import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { JWT_KEY_SET } from 'auth';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { StorageService } from './../src/storage/storage.service.js';

/**
 * Integration test: the whole app against a REAL Postgres 17 (Testcontainers, needs Docker), so
 * the migrations and queries run as in production.
 * Fakes: Keycloak (tokens signed with a test key) and object storage (not used by these routes).
 */

const ISSUER = 'https://keycloak.test/realms/mappick';
const USER_ID = 'b6f1c7e2-0000-4000-8000-000000000001';
const STEAM64_ID = '76561198034202275';

describe('user-service (e2e, real Postgres)', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<App>;
  let privateKey: CryptoKey;

  const bearer = async (expiresIn = '5m') => {
    const token = await new SignJWT({ sub: USER_ID })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(privateKey);
    return `Bearer ${token}`;
  };

  /** What Traefik does. Always expects 200 and an empty, uncacheable answer; returns X-Steam64-Id. */
  async function identity(authorization?: string): Promise<string | undefined> {
    const call = request(app.getHttpServer()).get('/internal/identity');
    if (authorization) call.set('Authorization', authorization);
    const res = await call.expect(200).expect('Cache-Control', 'no-store');
    expect(res.text).toBe('');
    return res.headers['x-steam64-id'];
  }

  const put = async (path: string, body: object) =>
    request(app.getHttpServer()).put(path).set('Authorization', await bearer()).send(body).expect(200);

  /** The real onboarding: first visit creates the row, then consent, then the Steam64 ID. */
  async function onboard() {
    await request(app.getHttpServer()).get('/me').set('Authorization', await bearer()).expect(200);
    await put('/me/consent', { consentGiven: true });
    await put('/me/steam64-id', { steam64Id: STEAM64_ID });
  }

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:17').start();
    process.env.DATABASE_URL = postgres.getConnectionUri();
    process.env.KEYCLOAK_ISSUER = ISSUER;

    // Act as Keycloak: the app only gets the public key.
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' };

    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(JWT_KEY_SET)
      .useValue(createLocalJWKSet({ keys: [jwk] }))
      .overrideProvider(StorageService)
      .useValue({})
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init(); // runs the migrations against the container
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
  });

  beforeEach(async () => {
    await app.get(DataSource).query('TRUNCATE users');
  });

  it('GET /me → 401 without a token: only marked routes are public', () =>
    request(app.getHttpServer()).get('/me').expect(401));

  describe('GET /internal/identity', () => {
    it('no token → no X-Steam64-Id', async () => {
      expect(await identity()).toBeUndefined();
    });

    it('invalid or expired token → no X-Steam64-Id, even if the user has a Steam64 ID', async () => {
      await onboard();
      expect(await identity('Bearer not.a.jwt')).toBeUndefined();
      expect(await identity(await bearer('-1m'))).toBeUndefined();
    });

    it('valid token, no user row → no X-Steam64-Id, and no row is created', async () => {
      expect(await identity(await bearer())).toBeUndefined();
      expect(await app.get(DataSource).query('SELECT 1 FROM users')).toEqual([]);
    });

    it('valid token, consent given but no linked Steam64 ID → no X-Steam64-Id', async () => {
      await request(app.getHttpServer()).get('/me').set('Authorization', await bearer()).expect(200);
      await put('/me/consent', { consentGiven: true });
      expect(await identity(await bearer())).toBeUndefined();
    });

    it('valid token with a linked Steam64 ID → X-Steam64-Id', async () => {
      await onboard();
      expect(await identity(await bearer())).toBe(STEAM64_ID);
    });

    it('consent withdrawn → no X-Steam64-Id any more', async () => {
      await onboard();
      await put('/me/consent', { consentGiven: false });
      expect(await identity(await bearer())).toBeUndefined();
    });
  });
});
