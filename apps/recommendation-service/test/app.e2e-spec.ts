import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Global, INestApplication, Module } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';
import { REDIS_CLIENT } from './../src/redis/redis.constants.js';

// Fakes so the e2e test needs no running Redis or RabbitMQ (Testcontainers can replace these later).
const redis = {
  ping: vi.fn(),
  quit: vi.fn().mockResolvedValue('OK'),
};

/**
 * Replaces MessagingModule. Without the real RabbitMQModule nothing subscribes to queues
 * (app.init() would otherwise wait for a broker).
 */
@Global()
@Module({
  providers: [{ provide: AmqpConnection, useValue: { publish: vi.fn() } }],
  exports: [AmqpConnection],
})
class FakeMessagingModule {}

describe('recommendation-service (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    process.env.REDIS_URL = 'redis://redis.test:6379'; // required config; the client is faked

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
  });

  it('/health returns 200 without a token', () => {
    redis.ping.mockResolvedValue('PONG');
    return request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok', redis: 'up' });
  });

  it('/health still returns 200 when Redis is down', () => {
    redis.ping.mockRejectedValue(new Error('ECONNREFUSED'));
    return request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok', redis: 'down' });
  });

  it('unknown route returns 404', () => {
    return request(app.getHttpServer()).get('/does-not-exist').expect(404);
  });
});
