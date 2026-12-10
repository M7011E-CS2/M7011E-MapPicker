import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RedisCacheModule } from './cache/cache.module.js';
import { HealthController } from './health/health.controller.js';
import { ImportModule } from './import/import.module.js';
import { LeetifyModule } from './leetify/leetify.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { PlayersModule } from './players/players.module.js';

/**
 * leetify-service is stateless: it has no database of its own.
 * Leetify data is fetched over HTTP and cached in Redis (cache only, never the source of truth).
 * Work arrives as RabbitMQ events (import.requested); results leave as events (profile.imported, matches.imported).
 */
@Module({
  imports: [
    // Loads .env (local dev) and process.env (Kubernetes) into ConfigService.
    ConfigModule.forRoot({ isGlobal: true }),
    RedisCacheModule,
    MessagingModule,
    LeetifyModule,
    ImportModule,
    PlayersModule, // TODO(demo): demo-only read endpoint, remove when the import flow is redone
  ],
  controllers: [HealthController],
})
export class AppModule {}
