import { zstdCompressSync } from 'node:zlib';
import { AmqpConnection, Nack } from '@golevelup/nestjs-rabbitmq';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { JWT_KEY_SET } from 'auth';
import { Events } from 'contracts';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { DemoParsedListener } from './../src/events/demo-parsed.listener.js';
import { DemoProcessingListener } from './../src/events/demo-processing.listener.js';
import { PlayerUnlinkedListener } from './../src/events/player-unlinked.listener.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';
import { StorageService } from './../src/storage/storage.service.js';

/**
 * Integration test: the whole app against a REAL Postgres 17 (Testcontainers, needs Docker).
 * The migration (enum type, indexes), the quota lock, the conditional updates and the estimate SQL
 * run exactly as in production.
 * Fakes: RabbitMQ (publish is recorded, listeners are called directly), Keycloak (tokens signed with
 * a test key) and object storage (an in-memory map standing in for RustFS).
 */

const ISSUER = 'https://keycloak.test/realms/mappick';
const ALICE = '76561198000000001';
const BOB = '76561198000000002';
const MB = 1024 * 1024;
const HEADER = Buffer.from('PBDEMS2\0', 'latin1');

/** Replaces MessagingModule: nothing connects to RabbitMQ. `connection` is undefined, as while reconnecting. */
const amqp = { publish: vi.fn(), connection: undefined };

@Global()
@Module({
  providers: [{ provide: AmqpConnection, useValue: amqp }],
  exports: [AmqpConnection],
})
class FakeMessagingModule {}

/** Stands in for RustFS: files are kept in a map, the "signed link" is a fake URL. */
class FakeStorage {
  readonly files = new Map<string, Buffer>();

  async getSignedUploadUrl(key: string, sizeBytes: number) {
    return { url: `https://files.test/cs2-demos/${key}?size=${sizeBytes}`, expiresAt: new Date(Date.now() + 900_000) };
  }
  async getObjectSize(key: string) {
    return this.files.get(key)?.length ?? null;
  }
  async readFirstBytes(key: string, length: number) {
    return new Uint8Array((this.files.get(key) ?? Buffer.alloc(0)).subarray(0, length));
  }
  async delete(key: string) {
    this.files.delete(key);
  }
  async deleteAllWithPrefix(prefix: string) {
    // Deleting the current entry while iterating a Map is safe in JavaScript.
    for (const key of this.files.keys()) if (key.startsWith(prefix)) this.files.delete(key);
  }
}

/** A file of exactly `size` bytes; a real demo starts with the CS2 header. */
function demoFile(size: number, header: Buffer = HEADER): Buffer {
  const file = Buffer.alloc(size);
  header.copy(file);
  return file;
}

describe('demo-service (e2e, real Postgres)', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<App>;
  let privateKey: CryptoKey;
  const storage = new FakeStorage();

  const token = (sub: string, claims: Record<string, unknown> = {}) =>
    new SignJWT({ sub, ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

  const server = () => request(app.getHttpServer());
  /**
   * The headers of a request from this player as the gateway forwards it: their token, plus
   * X-Steam64-Id from user-service. null = a user who has not linked Steam (no header).
   */
  const as = async (steam64Id: string | null = ALICE): Promise<Record<string, string>> => ({
    Authorization: `Bearer ${await token(`user-${steam64Id ?? 'none'}`)}`,
    ...(steam64Id ? { 'X-Steam64-Id': steam64Id } : {}),
  });

  /** POST /api/demos → the new demo id. */
  async function createDemo(steam64Id = ALICE, size = 2 * MB): Promise<string> {
    const res = await server().post('/').set(await as(steam64Id)).send({ size }).expect(201);
    return res.body.demoId as string;
  }

  /** What the browser does with the signed link. */
  function upload(steam64Id: string, demoId: string, file: Buffer) {
    storage.files.set(`${steam64Id}/${demoId}.dem`, file);
  }

  const publishedKeys = () => amqp.publish.mock.calls.map((call) => call[1] as string);

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:17').start();
    process.env.DATABASE_URL = postgres.getConnectionUri();
    process.env.KEYCLOAK_ISSUER = ISSUER;
    process.env.DEMO_MAX_TOTAL_BYTES = String(300 * MB); // small, so the total quota is easy to reach

    // Act as Keycloak: the app only gets the public key.
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' };

    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideModule(MessagingModule)
      .useModule(FakeMessagingModule)
      .overrideProvider(JWT_KEY_SET)
      .useValue(createLocalJWKSet({ keys: [jwk] }))
      .overrideProvider(StorageService)
      .useValue(storage)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init(); // runs the migration against the container
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
    delete process.env.DEMO_MAX_TOTAL_BYTES;
  });

  beforeEach(async () => {
    await app.get(DataSource).query('TRUNCATE demo_uploads');
    storage.files.clear();
    amqp.publish.mockReset();
  });

  describe('public routes', () => {
    it('GET /health → 200 without a token (not swallowed by GET /:id)', () =>
      server().get('/health').expect(200).expect({ status: 'ok', database: 'up' }));

    it('GET /docs-json → the OpenAPI spec lists the demo routes', async () => {
      const res = await server().get('/docs-json').expect(200);
      expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/', '/{id}', '/{id}/complete', '/health']));
      expect(Object.keys(res.body.paths['/'].post.responses)).toEqual(expect.arrayContaining(['201', '400', '401', '409', '429']));
    });
  });

  describe('auth and validation (failure tests)', () => {
    it.each([
      ['POST /', () => server().post('/').send({ size: 2 * MB })],
      ['GET /', () => server().get('/')],
      ['GET /:id', () => server().get('/0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a')],
      ['POST /:id/complete', () => server().post('/0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a/complete')],
    ])('%s → 401 without a token', (_, call) => call().expect(401));

    it('409 for a user without a linked Steam account', async () => {
      await server().post('/').set(await as(null)).send({ size: 2 * MB }).expect(409);
      await server().get('/').set(await as(null)).expect(409);
    });

    it('409 for a token with a steam64_id claim but no X-Steam64-Id header: the claim is ignored', async () => {
      const authorization = `Bearer ${await token('user-claim', { steam64_id: ALICE })}`;
      await server().post('/').set({ Authorization: authorization }).send({ size: 2 * MB }).expect(409);
      await server().get('/').set({ Authorization: authorization }).expect(409);
    });

    it('401 for X-Steam64-Id without a token: the header is not a login', async () => {
      await server().get('/').set({ 'X-Steam64-Id': ALICE }).expect(401);
    });

    it.each([
      ['size below 1 KiB', { size: 1023 }],
      ['size above 500 MiB', { size: 500 * MB + 1 }],
      ['size as a string', { size: '2048' }],
      ['no size', {}],
      ['playedAt that is not a date', { size: 2 * MB, playedAt: 'yesterday' }],
      ['an unknown field (e.g. trying to pick the owner)', { size: 2 * MB, steam64Id: BOB }],
    ])('POST / → 400 for %s, nothing stored', async (_, body) => {
      await server().post('/').set(await as()).send(body).expect(400);
      expect(await app.get(DataSource).query('SELECT 1 FROM demo_uploads')).toEqual([]);
    });

    it('400 when :id is not a UUID', async () => {
      const auth = await as();
      await server().get('/not-a-uuid').set(auth).expect(400);
      await server().post('/not-a-uuid/complete').set(auth).expect(400);
    });

    it('GET /?limit=0 → 400', async () => {
      await server().get('/?limit=0').set(await as()).expect(400);
    });
  });

  describe('upload flow', () => {
    it('create → upload → complete → QUEUED with estimate → PROCESSING → PARSED, file deleted', async () => {
      const auth = await as();
      const created = await server().post('/').set(auth).send({ size: 2 * MB }).expect(201);
      const demoId = created.body.demoId as string;
      expect(created.body.uploadUrl).toContain(`${ALICE}/${demoId}.dem`);
      expect(Number.isNaN(Date.parse(created.body.expiresAt))).toBe(false);
      expect((await server().get(`/${demoId}`).set(auth).expect(200)).body.status).toBe('PENDING');

      upload(ALICE, demoId, demoFile(2 * MB));
      const completed = await server().post(`/${demoId}/complete`).set(auth).expect(200);
      expect(completed.body.status).toBe('QUEUED');
      expect(publishedKeys()).toEqual([Events.DemoUploaded, Events.DemoStatusChanged]);
      expect(amqp.publish.mock.calls[0][2]).toEqual(
        expect.objectContaining({ demoId, steam64Id: ALICE, objectKey: `${ALICE}/${demoId}.dem`, sizeBytes: 2 * MB }),
      );
      const [row] = await app.get(DataSource).query('SELECT published_at FROM demo_uploads WHERE id = $1', [demoId]);
      expect(row.published_at).not.toBeNull();

      // Nothing ahead, defaults (no parsed history), no RabbitMQ connection → 1 worker: 2 s + 2 MiB × 20 ms ≈ 2 s.
      const queued = await server().get(`/${demoId}`).set(auth).expect(200);
      expect(queued.body).toEqual(expect.objectContaining({ status: 'QUEUED', queuePosition: 0, estimatedSecondsLeft: 2 }));
      expect(queued.body).not.toHaveProperty('publishedAt');
      expect(queued.body).not.toHaveProperty('jobMs');

      await app.get(DemoProcessingListener).handle({ eventId: 'e1', occurredAt: new Date().toISOString(), demoId });
      expect((await server().get(`/${demoId}`).set(auth).expect(200)).body.status).toBe('PROCESSING');

      await app.get(DemoParsedListener).handle({ eventId: 'e2', occurredAt: new Date().toISOString(), demoId, steam64Id: ALICE, jobMs: 3100 });
      const parsed = await server().get(`/${demoId}`).set(auth).expect(200);
      expect(parsed.body).toEqual(expect.objectContaining({ status: 'PARSED', failReason: null }));
      expect(parsed.body.finishedAt).not.toBeNull();
      expect(parsed.body).not.toHaveProperty('estimatedSecondsLeft');
      expect(storage.files.size).toBe(0);
    });

    it('a second demo waits behind the first: position 1 and a longer estimate', async () => {
      const auth = await as();
      const first = await createDemo(ALICE, 100 * MB);
      const second = await createDemo(ALICE, 100 * MB);
      upload(ALICE, first, demoFile(100 * MB));
      upload(ALICE, second, demoFile(100 * MB));
      await server().post(`/${first}/complete`).set(auth).expect(200);
      await server().post(`/${second}/complete`).set(auth).expect(200);

      const res = await server().get(`/${second}`).set(auth).expect(200);
      // ahead: 2 s + 100 MiB × 20 ms = 4 s; own: 4 s
      expect(res.body).toEqual(expect.objectContaining({ queuePosition: 1, estimatedSecondsLeft: 8 }));
    });

    it('complete before the file is uploaded → 409, still PENDING', async () => {
      const auth = await as();
      const demoId = await createDemo();
      await server().post(`/${demoId}/complete`).set(auth).expect(409);
      expect((await server().get(`/${demoId}`).set(auth)).body.status).toBe('PENDING');
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('not a CS2 demo → FAILED/INVALID_FILE (200), file deleted, not sent to the parser', async () => {
      const auth = await as();
      const demoId = await createDemo();
      upload(ALICE, demoId, demoFile(2 * MB, Buffer.from('HL2DEMO\0', 'latin1')));

      const res = await server().post(`/${demoId}/complete`).set(auth).expect(200);
      expect(res.body).toEqual(expect.objectContaining({ status: 'FAILED', failReason: 'INVALID_FILE' }));
      expect(storage.files.size).toBe(0);
      expect(publishedKeys()).toEqual([Events.DemoStatusChanged]);
    });

    it('a .dem.zst with playedAt → QUEUED, and playedAt reaches the response and demo.uploaded', async () => {
      const auth = await as();
      const file = zstdCompressSync(demoFile(2 * MB));
      const playedAt = new Date(Date.now() - 86_400_000).toISOString();
      // An empty 2 MiB file compresses to almost nothing: pad it over the 1 KiB minimum.
      const padded = Buffer.concat([file, Buffer.alloc(2048)]);
      const created = await server().post('/').set(auth).send({ size: padded.length, playedAt }).expect(201);
      const demoId = created.body.demoId as string;
      upload(ALICE, demoId, padded);

      const res = await server().post(`/${demoId}/complete`).set(auth).expect(200);
      expect(res.body).toEqual(expect.objectContaining({ status: 'QUEUED', playedAt }));
      expect(amqp.publish.mock.calls[0][2]).toEqual(expect.objectContaining({ demoId, playedAt }));
    });

    it('playedAt in the far past is ignored, not rejected', async () => {
      const auth = await as();
      const created = await server().post('/').set(auth).send({ size: 2 * MB, playedAt: '2001-01-01T00:00:00Z' }).expect(201);
      const res = await server().get(`/${created.body.demoId}`).set(auth).expect(200);
      expect(res.body.playedAt).toBeNull();
    });

    it('wrong size → FAILED/INVALID_FILE', async () => {
      const auth = await as();
      const demoId = await createDemo(ALICE, 2 * MB);
      upload(ALICE, demoId, demoFile(2 * MB - 1));
      const res = await server().post(`/${demoId}/complete`).set(auth).expect(200);
      expect(res.body.failReason).toBe('INVALID_FILE');
    });

    it('two /complete requests at the same moment → demo.uploaded is published exactly once', async () => {
      const auth = await as();
      const demoId = await createDemo();
      upload(ALICE, demoId, demoFile(2 * MB));

      const responses = await Promise.all([
        server().post(`/${demoId}/complete`).set(auth),
        server().post(`/${demoId}/complete`).set(auth),
      ]);

      expect(responses.map((r) => r.status)).toEqual([200, 200]);
      expect(responses.map((r) => r.body.status)).toEqual(['QUEUED', 'QUEUED']);
      expect(publishedKeys().filter((key) => key === Events.DemoUploaded)).toHaveLength(1);
      expect(publishedKeys().filter((key) => key === Events.DemoStatusChanged)).toHaveLength(1);
    });

    it('a late demo.processing after PARSED does not move the demo backwards', async () => {
      const auth = await as();
      const demoId = await createDemo();
      upload(ALICE, demoId, demoFile(2 * MB));
      await server().post(`/${demoId}/complete`).set(auth).expect(200);
      await app.get(DemoParsedListener).handle({ eventId: 'e1', occurredAt: new Date().toISOString(), demoId, steam64Id: ALICE, jobMs: 100 });
      await app.get(DemoProcessingListener).handle({ eventId: 'e2', occurredAt: new Date().toISOString(), demoId });

      expect((await server().get(`/${demoId}`).set(auth)).body.status).toBe('PARSED');
    });

    it('invalid parser event → Nack(false), nothing changes', async () => {
      const result = await app.get(DemoParsedListener).handle({ demoId: 'abc', steam64Id: ALICE, jobMs: 1 });
      expect(result).toBeInstanceOf(Nack);
    });
  });

  describe('list', () => {
    it("returns only the caller's demos, newest first, honouring limit", async () => {
      const first = await createDemo(ALICE);
      const second = await createDemo(ALICE);
      await createDemo(BOB);

      const all = await server().get('/').set(await as()).expect(200);
      expect(all.body.map((d: { id: string }) => d.id)).toEqual([second, first]);
      expect(all.body[0]).not.toHaveProperty('queuePosition');

      const limited = await server().get('/?limit=1').set(await as()).expect(200);
      expect(limited.body.map((d: { id: string }) => d.id)).toEqual([second]);
    });
  });

  describe('quota', () => {
    it('a 4th active demo for the same player → 429; other players are not affected', async () => {
      for (let i = 0; i < 3; i++) await createDemo(ALICE);
      await server().post('/').set(await as()).send({ size: 2 * MB }).expect(429);
      await createDemo(BOB);
    });

    it('5 creates at the same moment → exactly 3 succeed (the lock makes the check safe)', async () => {
      const auth = await as();
      const responses = await Promise.all(
        Array.from({ length: 5 }, () => server().post('/').set(auth).send({ size: 2 * MB })),
      );
      expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 201, 201, 429, 429]);
      const [{ count }] = await app.get(DataSource).query('SELECT count(*)::int AS count FROM demo_uploads');
      expect(count).toBe(3);
    });

    it('the total size across all players is capped (300 MiB in this test) → 429', async () => {
      await createDemo(ALICE, 200 * MB);
      await server().post('/').set(await as(BOB)).send({ size: 200 * MB }).expect(429);
    });

    it('finished demos no longer count', async () => {
      const auth = await as();
      const ids = [await createDemo(), await createDemo(), await createDemo()];
      upload(ALICE, ids[0], demoFile(2 * MB));
      await server().post(`/${ids[0]}/complete`).set(auth).expect(200);
      await app.get(DemoParsedListener).handle({ eventId: 'e', occurredAt: new Date().toISOString(), demoId: ids[0], steam64Id: ALICE, jobMs: 1 });
      await createDemo();
    });
  });

  describe('ownership (failure tests)', () => {
    it("another player's demo answers 404, like one that does not exist", async () => {
      const demoId = await createDemo(ALICE);
      upload(ALICE, demoId, demoFile(2 * MB));
      const bob = await as(BOB);

      await server().get(`/${demoId}`).set(bob).expect(404);
      await server().post(`/${demoId}/complete`).set(bob).expect(404);
      await server().get('/0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a').set(bob).expect(404);
      // Bob's attempt changed nothing.
      expect((await server().get(`/${demoId}`).set(await as())).body.status).toBe('PENDING');
      expect(amqp.publish).not.toHaveBeenCalled();
    });
  });

  describe('player.unlinked', () => {
    it("deletes all of the player's rows and files, and nobody else's", async () => {
      const aliceDemo = await createDemo(ALICE);
      const bobDemo = await createDemo(BOB);
      upload(ALICE, aliceDemo, demoFile(2 * MB));
      upload(BOB, bobDemo, demoFile(2 * MB));

      await app.get(PlayerUnlinkedListener).handle({ eventId: 'e', occurredAt: new Date().toISOString(), steam64Id: ALICE });

      const rows = await app.get(DataSource).query('SELECT id FROM demo_uploads');
      expect(rows).toEqual([{ id: bobDemo }]);
      expect([...storage.files.keys()]).toEqual([`${BOB}/${bobDemo}.dem`]);
    });
  });
});
