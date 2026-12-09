import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Global, INestApplication, Module } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { REDIS_CLIENT } from './../src/cache/cache.constants.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';

// Fakes so the e2e test needs no running Redis or RabbitMQ (Testcontainers can replace these later).
const redis = {
  ping: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  quit: vi.fn().mockResolvedValue('OK'),
};
const amqp = { publish: vi.fn() };

/**
 * Replaces MessagingModule. Without the real RabbitMQModule nothing subscribes to queues
 * (app.init() would otherwise wait for a broker); listeners still get an AmqpConnection.
 */
@Global()
@Module({
  providers: [{ provide: AmqpConnection, useValue: amqp }],
  exports: [AmqpConnection],
})
class FakeMessagingModule {}

const STEAM_ID = '76561198034202275';

describe('leetify-service (e2e)', () => {
  let app: INestApplication<App>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    // Required config. A fake host: e2e tests must never call the real Leetify API.
    process.env.LEETIFY_BASE_URL = 'https://leetify.test';
    process.env.LEETIFY_API_KEY = 'test-api-key';
    process.env.REDIS_URL = 'redis://redis.test:6379';

    // Leetify is mocked at the fetch level, so the whole chain
    // controller → service → cache → client runs for real.
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    redis.get.mockResolvedValue(null); // cache miss
    redis.set.mockResolvedValue('OK');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(REDIS_CLIENT)
      .useValue(redis)
      .overrideModule(MessagingModule)
      .useModule(FakeMessagingModule)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app); // same ValidationPipe as main.ts
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
  });

  describe('/health', () => {
    it('returns 200 without a token', () => {
      redis.ping.mockResolvedValue('PONG');
      return request(app.getHttpServer())
        .get('/health')
        .expect(200)
        .expect({ status: 'ok', redis: 'up' });
    });

    it('still returns 200 when Redis is down', () => {
      redis.ping.mockRejectedValue(new Error('ECONNREFUSED'));
      return request(app.getHttpServer())
        .get('/health')
        .expect(200)
        .expect({ status: 'ok', redis: 'down' });
    });
  });

  describe('GET /players/:steam64Id/profile', () => {
    it('200 with the profile (cache miss → Leetify → cached)', async () => {
      fetchMock.mockResolvedValue(
        Response.json({
          steam64_id: STEAM_ID,
          name: 's1mple',
          winrate: 0.4333,
          total_matches: 3662,
          ranks: { leetify: 2.68, premier: 26235, faceit: 10, faceit_elo: 3555 },
        }),
      );

      await request(app.getHttpServer())
        .get(`/players/${STEAM_ID}/profile`)
        .expect(200)
        .expect({
          name: 's1mple',
          winrate: 0.4333,
          totalMatches: 3662,
          ranks: { premier: 26235, faceit: 10, faceitElo: 3555, leetify: 2.68, wingman: null, renown: null, competitive: [] },
        });
      expect(redis.set).toHaveBeenCalledWith(`leetify:profile:${STEAM_ID}`, expect.any(String), 'EX', 600);
    });

    it('400 on an invalid Steam64 ID, without calling Leetify', async () => {
      await request(app.getHttpServer()).get('/players/12345/profile').expect(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('404 when the player is not on Leetify', () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
      return request(app.getHttpServer()).get(`/players/${STEAM_ID}/profile`).expect(404);
    });

    it('503 when Leetify returns an error that is not retried', () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
      return request(app.getHttpServer()).get(`/players/${STEAM_ID}/profile`).expect(503);
    });
  });

  it('unknown route returns 404', () => {
    return request(app.getHttpServer()).get('/does-not-exist').expect(404);
  });
});
