import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule, JwtAuthGuard } from 'auth';
import { EventsModule } from './events/events.module.js';
import { Friendship } from './friendships/friendship.entity.js';
import { FriendshipsModule } from './friendships/friendships.module.js';
import { HealthController } from './health/health.controller.js';
import { Member } from './members/member.entity.js';
import { MembersModule } from './members/members.module.js';
import { RemovedMember } from './members/removed-member.entity.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { CreateFriends1798894800000 } from './migrations/1798894800000-CreateFriends.js';
import { SuggestionsModule } from './suggestions/suggestions.module.js';
import { Teammate } from './suggestions/teammate.entity.js';

/**
 * friend-service: stores who is friends with whom, friend requests, friend codes and teammate
 * suggestions in its own Postgres database (AGENTS.md rule 1). It holds no stats.
 * Everything is keyed on the Keycloak user id, because a Steam64 ID can change.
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
        entities: [Member, RemovedMember, Friendship, Teammate],
        migrations: [CreateFriends1798894800000],
        migrationsRun: true, // apply pending migrations on startup
        synchronize: false, // never let TypeORM change the schema on its own
      }),
    }),
    // No gatewayIdentity: Steam64 IDs come with the events, never from the request.
    AuthModule,
    MessagingModule,
    MembersModule,
    FriendshipsModule,
    SuggestionsModule,
    EventsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Every route needs a valid Keycloak token unless it is marked @Public() (AGENTS.md security rules).
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
  ],
})
export class AppModule {}
