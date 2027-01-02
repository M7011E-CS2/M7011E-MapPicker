import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';

/**
 * Integration test: the whole app against a REAL Postgres 17 (Testcontainers, needs Docker).
 * Fake: RabbitMQ (nothing subscribes to real queues).
 */

/** Replaces MessagingModule. */
@Global()
@Module({
  providers: [{ provide: AmqpConnection, useValue: { publish: vi.fn() } }],
  exports: [AmqpConnection],
})
class FakeMessagingModule {}

describe('friend-service (e2e, real Postgres)', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<App>;

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:17').start();
    process.env.DATABASE_URL = postgres.getConnectionUri();
    process.env.KEYCLOAK_ISSUER = 'https://keycloak.test/realms/mappick';

    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideModule(MessagingModule)
      .useModule(FakeMessagingModule)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
  });

  it('GET /health → 200 without a token, database up', () =>
    request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok', database: 'up' }));

  it('GET /docs → Swagger UI opens without a token', () =>
    request(app.getHttpServer()).get('/docs').expect(200).expect('Content-Type', /html/));
});
