import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule, JwtAuthGuard } from 'auth';
import { EventsModule } from './events/events.module.js';
import { HealthController } from './health/health.controller.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { CreateStats1765195200000 } from './migrations/1765195200000-CreateStats.js';
import { AddDetailedStats1765281600000 } from './migrations/1765281600000-AddDetailedStats.js';
import { KeyStatsOnSteam64Id1797076800000 } from './migrations/1797076800000-KeyStatsOnSteam64Id.js';
import { AddDemoMatches1798578000000 } from './migrations/1798578000000-AddDemoMatches.js';
import { CompetitiveRank } from './stats/competitive-rank.entity.js';
import { DemoMatch } from './stats/demo-match.entity.js';
import { PlayerMatch } from './stats/player-match.entity.js';
import { PlayerProfile } from './stats/player-profile.entity.js';
import { ProfileSnapshot } from './stats/profile-snapshot.entity.js';
import { RegisteredPlayer } from './stats/registered-player.entity.js';
import { StatsModule } from './stats/stats.module.js';

/**
 * stats-service: stores each player's Leetify profile and recent matches in its own
 * Postgres database (AGENTS.md rule 1) and serves the caller's per-map stats.
 * Everything is keyed on the player's Steam64 ID; no Keycloak user ids are stored.
 * Data arrives as RabbitMQ events (profile.imported, matches.imported, demo.parsed,
 * player.linked, player.unlinked).
 */
@Module({
  imports: [
    // Loads .env (local dev) and process.env (Kubernetes) into ConfigService.
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('DATABASE_URL'), // fail fast if missing
        entities: [PlayerProfile, PlayerMatch, CompetitiveRank, ProfileSnapshot, DemoMatch, RegisteredPlayer],
        migrations: [
          CreateStats1765195200000,
          AddDetailedStats1765281600000,
          KeyStatsOnSteam64Id1797076800000,
          AddDemoMatches1798578000000,
        ],
        migrationsRun: true, // apply pending migrations on startup
        synchronize: false, // never let TypeORM change the schema on its own
      }),
    }),
    AuthModule,
    MessagingModule,
    StatsModule,
    EventsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Every route needs a valid Keycloak token unless it is marked @Public() (AGENTS.md security rules).
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
  ],
})
export class AppModule {}
