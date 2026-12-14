import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health/health.controller.js';
import { LobbyModule } from './lobby/lobby.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { PlayerStatsModule } from './player-stats/player-stats.module.js';
import { RankingModule } from './ranking/ranking.module.js';
import { RedisModule } from './redis/redis.module.js';

/**
 * recommendation-service is stateless: it has no database of its own.
 * Its data lives in Redis (cache only, rebuildable) and arrives as RabbitMQ events.
 *
 *   redis/         one shared Redis connection
 *   messaging/     RabbitMQ connection, exchange and dead-letter queue
 *   player-stats/  Redis copy of each player's wins/losses per map (fed by stats events)
 *   ranking/       ranks maps for a set of players (pure logic, no I/O)
 *   lobby/         lobbies and their members, REST + WebSocket for live updates
 */
@Module({
  imports: [
    // Loads .env (local dev) and process.env (Kubernetes) into ConfigService.
    ConfigModule.forRoot({ isGlobal: true }),
    RedisModule,
    MessagingModule,
    PlayerStatsModule,
    RankingModule,
    LobbyModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
