import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { JWT_KEY_SET } from 'auth';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';
import { CreateUsers1765670400000 } from './../src/migrations/1765670400000-CreateUsers.js';
import { UniqueSteam64Id1765756800000 } from './../src/migrations/1765756800000-UniqueSteam64Id.js';
import { CreateOutboxEvents1798664400000 } from './../src/migrations/1798664400000-CreateOutboxEvents.js';
import { OutboxService } from './../src/outbox/outbox.service.js';
import { StorageService } from './../src/storage/storage.service.js';

/**
 * Integration test: the whole app against a REAL Postgres 17 (Testcontainers, needs Docker), so
 * the migrations and queries run as in production.
 * Fakes: Keycloak (tokens signed with a test key), object storage and RabbitMQ (both record calls).
 */

const ISSUER = 'https://keycloak.test/realms/mappick';
const USER_ID = 'b6f1c7e2-0000-4000-8000-000000000001';
const OTHER_USER_ID = 'b6f1c7e2-0000-4000-8000-000000000002';
const STEAM64_ID = '76561198034202275';
const OTHER_STEAM64_ID = '76561198000000001';

const storage = { delete: vi.fn(), getSignedReadUrl: vi.fn(async () => 'https://files.test/signed') };
const amqp = { publish: vi.fn() };

/** Replaces MessagingModule: nothing connects to RabbitMQ. */
@Global()
@Module({
  providers: [{ provide: AmqpConnection, useValue: amqp }],
  exports: [AmqpConnection],
})
class FakeMessagingModule {}

describe('user-service (e2e, real Postgres)', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<App>;
  let privateKey: CryptoKey;

  const bearer = async (expiresIn = '5m', sub = USER_ID) => {
    const token = await new SignJWT({ sub })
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
      .useValue(storage)
      .overrideModule(MessagingModule)
      .useModule(FakeMessagingModule)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init(); // runs the migrations against the container
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
  });

  beforeEach(async () => {
    await app.get(DataSource).query('TRUNCATE users, outbox_events');
    vi.restoreAllMocks(); // spies on real services
    storage.delete.mockReset();
    amqp.publish.mockReset().mockResolvedValue(true);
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

  describe('user changes and their events', () => {
    type Method = 'get' | 'put' | 'post' | 'delete';
    const send = async (method: Method, path: string, body?: object, sub = USER_ID) =>
      request(app.getHttpServer())[method](path).set('Authorization', await bearer('5m', sub)).send(body);
    const sql = (query: string, params?: unknown[]) => app.get(DataSource).query(query, params);

    /** The outbox in publishing order, without the generated envelope. */
    async function events(): Promise<unknown[]> {
      const rows: { id: string; routing_key: string; payload: Record<string, unknown> }[] = await sql(
        'SELECT id, routing_key, payload FROM outbox_events ORDER BY seq',
      );
      return rows.map(({ id, routing_key, payload }) => {
        const { eventId, occurredAt, ...data } = payload;
        expect(eventId).toBe(id);
        expect(new Date(occurredAt as string).toISOString()).toBe(occurredAt);
        return [routing_key, data];
      });
    }
    const linked = (steam64Id: string) => ['player.linked', { steam64Id }];
    const unlinked = (steam64Id: string) => ['player.unlinked', { steam64Id }];
    const importRequested = (steam64Id: string) => ['import.requested', { userId: USER_ID, steam64Id }];
    const profileUpdated = (steam64Id: string | null, displayName: string | null) => [
      'player.profile_updated',
      { userId: USER_ID, steam64Id, displayName },
    ];
    const deleted = ['user.deleted', { userId: USER_ID }];

    const user = async () => (await sql('SELECT * FROM users WHERE id = $1', [USER_ID]))[0];
    /** Onboarded, with a picture, and an empty outbox. */
    async function existingUser() {
      await onboard();
      await sql(`UPDATE users SET avatar_key = 'avatars/a.webp'`);
      await sql('DELETE FROM outbox_events');
    }

    it('first link → player.linked + import.requested; giving consent sends nothing', async () => {
      await onboard();
      expect(await events()).toEqual([linked(STEAM64_ID), importRequested(STEAM64_ID)]);
    });

    it('the same Steam64 ID again → no events', async () => {
      await existingUser();
      expect((await send('put', '/me/steam64-id', { steam64Id: STEAM64_ID })).status).toBe(200);
      expect(await events()).toEqual([]);
    });

    it('another Steam64 ID → the old one is unlinked, the new one linked and imported', async () => {
      await existingUser();
      const res = await send('put', '/me/steam64-id', { steam64Id: OTHER_STEAM64_ID });
      expect(res.body).toMatchObject({ steam64Id: OTHER_STEAM64_ID, onboardingStep: 'done' });
      expect(await events()).toEqual([
        unlinked(STEAM64_ID),
        linked(OTHER_STEAM64_ID),
        importRequested(OTHER_STEAM64_ID),
      ]);
    });

    it('no consent, or an ID linked to another account → 409, no events', async () => {
      await sql('INSERT INTO users (id, consent_given, steam64_id) VALUES ($1, true, $2)', [OTHER_USER_ID, STEAM64_ID]);
      await send('get', '/me');
      expect((await send('put', '/me/steam64-id', { steam64Id: STEAM64_ID })).status).toBe(409);
      await send('put', '/me/consent', { consentGiven: true });
      expect((await send('put', '/me/steam64-id', { steam64Id: STEAM64_ID })).status).toBe(409);
      expect(await events()).toEqual([]);
    });

    it('parallel changes of the Steam64 ID → each old ID is unlinked exactly once', async () => {
      await existingUser();
      const ids = ['76561198000000011', '76561198000000012', '76561198000000013'];
      const answers = await Promise.all(ids.map((steam64Id) => send('put', '/me/steam64-id', { steam64Id })));
      expect(answers.map((res) => res.status)).toEqual([200, 200, 200]);

      const keys = (await events()) as [string, { steam64Id: string }][];
      const of = (key: string) => keys.filter(([k]) => k === key).map(([, data]) => data.steam64Id);
      const current = (await user()).steam64_id as string;
      expect(of('player.linked').sort()).toEqual(ids);
      expect([...of('player.unlinked'), current].sort()).toEqual([STEAM64_ID, ...ids].sort());
    });

    it('a failure after the update → neither the change nor any event is saved', async () => {
      await existingUser();
      const outbox = app.get(OutboxService);
      const realAdd = outbox.add.bind(outbox);
      // The first event is really inserted, the second one fails.
      vi.spyOn(outbox, 'add').mockImplementationOnce(realAdd).mockRejectedValueOnce(new Error('disk full'));

      expect((await send('put', '/me/steam64-id', { steam64Id: OTHER_STEAM64_ID })).status).toBe(500);
      expect((await user()).steam64_id).toBe(STEAM64_ID);
      expect(await events()).toEqual([]);
    });

    it('withdraw consent → Steam64 ID and picture gone, player.unlinked once', async () => {
      await existingUser();
      const res = await send('put', '/me/consent', { consentGiven: false });
      expect(res.body).toMatchObject({ steam64Id: null, avatarUrl: null, consentGiven: false, onboardingStep: 'consent' });
      expect(await user()).toMatchObject({ steam64_id: null, avatar_key: null, consent_given: false });
      expect(storage.delete).toHaveBeenCalledExactlyOnceWith('avatars/a.webp');

      expect((await send('put', '/me/consent', { consentGiven: false })).status).toBe(200);
      expect(await events()).toEqual([unlinked(STEAM64_ID)]);
    });

    it('PUT /me/display-name → 401 without a token, 404 without a row, 409 without consent', async () => {
      const body = { displayName: 'Rasmus' };
      await request(app.getHttpServer()).put('/me/display-name').send(body).expect(401);
      expect((await send('put', '/me/display-name', body)).status).toBe(404);
      await send('get', '/me');
      expect((await send('put', '/me/display-name', body)).status).toBe(409);
      expect(await events()).toEqual([]);
    });

    it('display name: saved and sent once, sent again with every import, and removed with the consent', async () => {
      await existingUser();
      const res = await send('put', '/me/display-name', { displayName: 'Åsa 玩家' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ displayName: 'Åsa 玩家', steam64Id: STEAM64_ID, onboardingStep: 'done' });
      expect((await send('put', '/me/display-name', { displayName: 'Åsa 玩家' })).status).toBe(200);
      expect(await events()).toEqual([profileUpdated(STEAM64_ID, 'Åsa 玩家')]);

      await sql('DELETE FROM outbox_events');
      await send('post', '/me/import');
      expect(await events()).toEqual([profileUpdated(STEAM64_ID, 'Åsa 玩家'), importRequested(STEAM64_ID)]);

      await sql('DELETE FROM outbox_events');
      expect((await send('put', '/me/consent', { consentGiven: false })).body).toMatchObject({ displayName: null });
      expect((await user()).display_name).toBeNull();
      expect(await events()).toEqual([unlinked(STEAM64_ID), profileUpdated(null, null)]);
    });

    it('a name chosen before the Steam64 ID is sent when the ID is linked', async () => {
      await send('get', '/me');
      await send('put', '/me/consent', { consentGiven: true });
      await send('put', '/me/display-name', { displayName: 'Rasmus' });
      expect(await events()).toEqual([]);
      await send('put', '/me/steam64-id', { steam64Id: STEAM64_ID });
      expect(await events()).toEqual([
        linked(STEAM64_ID),
        profileUpdated(STEAM64_ID, 'Rasmus'),
        importRequested(STEAM64_ID),
      ]);
    });

    it('DELETE /me → row gone, both events; a second time 204 without events', async () => {
      await existingUser();
      expect((await send('delete', '/me')).status).toBe(204);
      expect(await user()).toBeUndefined();
      expect(storage.delete).toHaveBeenCalledExactlyOnceWith('avatars/a.webp');

      expect((await send('delete', '/me')).status).toBe(204);
      expect(await events()).toEqual([unlinked(STEAM64_ID), deleted]);
    });

    it('DELETE /me twice at the same time → the events are sent once', async () => {
      await existingUser();
      const answers = await Promise.all([send('delete', '/me'), send('delete', '/me')]);
      expect(answers.map((res) => res.status)).toEqual([204, 204]);
      expect(await events()).toEqual([unlinked(STEAM64_ID), deleted]);
    });

    it('DELETE /me when storage is down → 503, nothing changed', async () => {
      await existingUser();
      storage.delete.mockRejectedValue(new Error('storage down'));
      expect((await send('delete', '/me')).status).toBe(503);
      expect(await user()).toMatchObject({ steam64_id: STEAM64_ID, avatar_key: 'avatars/a.webp' });
      expect(await events()).toEqual([]);
    });

    it('DELETE /me and POST /me/import → 401 without a token', async () => {
      await request(app.getHttpServer()).delete('/me').expect(401);
      await request(app.getHttpServer()).post('/me/import').expect(401);
    });

    it('POST /me/import → 404 without a row, 409 without a Steam64 ID', async () => {
      expect((await send('post', '/me/import')).status).toBe(404);
      await send('get', '/me');
      expect((await send('post', '/me/import')).status).toBe(409);
      await send('put', '/me/consent', { consentGiven: true });
      expect((await send('post', '/me/import')).status).toBe(409);
      expect(await events()).toEqual([]);
    });

    it('POST /me/import → at most one per user per 60 seconds, also in parallel', async () => {
      await existingUser();
      const answers = await Promise.all([send('post', '/me/import'), send('post', '/me/import')]);
      expect(answers.map((res) => res.status).sort((a, b) => a - b)).toEqual([204, 429]);
      expect(await events()).toEqual([importRequested(STEAM64_ID)]);

      // Another user is not affected.
      await sql('INSERT INTO users (id, consent_given, steam64_id) VALUES ($1, true, $2)', [OTHER_USER_ID, OTHER_STEAM64_ID]);
      expect((await send('post', '/me/import', undefined, OTHER_USER_ID)).status).toBe(204);

      await sql(`UPDATE outbox_events SET created_at = now() - interval '61 seconds'`);
      expect((await send('post', '/me/import')).status).toBe(204);
    });

    it('the relay publishes the outbox in order and removes rows published over 7 days ago', async () => {
      await sql(`INSERT INTO outbox_events (id, routing_key, payload, published_at)
                 VALUES (gen_random_uuid(), 'player.linked', '{}', now() - interval '8 days'),
                        (gen_random_uuid(), 'player.linked', '{}', now() - interval '6 days')`);
      await onboard();

      await vi.waitFor(
        async () => expect(await sql('SELECT 1 FROM outbox_events WHERE published_at IS NULL')).toEqual([]),
        { timeout: 10_000, interval: 200 },
      );
      const rows = await sql(`SELECT routing_key, payload FROM outbox_events WHERE payload <> '{}' ORDER BY seq`);
      expect(rows).toHaveLength(2);
      expect(amqp.publish.mock.calls.map((call) => [call[1], call[2]])).toEqual(
        rows.map((r: { routing_key: string; payload: unknown }) => [r.routing_key, r.payload]),
      );
      expect(await sql(`SELECT 1 FROM outbox_events WHERE payload = '{}'`)).toHaveLength(1);
    });
  });

  it('the migration backfills one player.linked per player who is already linked', async () => {
    // A separate database, stopped at the version before the outbox.
    await app.get(DataSource).query('CREATE DATABASE backfill');
    const url = new URL(postgres.getConnectionUri());
    url.pathname = '/backfill';
    const before = [CreateUsers1765670400000, UniqueSteam64Id1765756800000];
    const connect = (migrations: (new () => object)[]) =>
      new DataSource({ type: 'postgres', url: url.href, migrations: migrations as never }).initialize();

    const old = await connect(before);
    await old.runMigrations();
    await old.query(`INSERT INTO users (id, consent_given, steam64_id) VALUES
      (gen_random_uuid(), true,  '76561198000000021'),
      (gen_random_uuid(), true,  '76561198000000022'),
      (gen_random_uuid(), true,  NULL),
      (gen_random_uuid(), false, '76561198000000023'),
      (gen_random_uuid(), false, NULL)`);
    await old.destroy();

    const current = await connect([...before, CreateOutboxEvents1798664400000]);
    try {
      await current.query(`SET TIME ZONE 'Asia/Tokyo'`); // occurredAt is UTC whatever the server's zone
      await current.runMigrations();
      const rows: { id: string; routing_key: string; payload: Record<string, string>; published_at: null }[] =
        await current.query('SELECT * FROM outbox_events');

      expect(rows.map((r) => r.payload.steam64Id).sort()).toEqual(['76561198000000021', '76561198000000022']);
      expect(new Set(rows.map((r) => r.id)).size).toBe(2);
      for (const { id, routing_key, payload, published_at } of rows) {
        expect(routing_key).toBe('player.linked');
        expect(published_at).toBeNull();
        expect(Object.keys(payload).sort()).toEqual(['eventId', 'occurredAt', 'steam64Id']);
        expect(payload.eventId).toBe(id);
        expect(new Date(payload.occurredAt).toISOString()).toBe(payload.occurredAt);
        expect(Math.abs(Date.now() - Date.parse(payload.occurredAt))).toBeLessThan(60_000);
      }
    } finally {
      await current.destroy();
    }
  });
});
