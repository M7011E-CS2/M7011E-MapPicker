import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule, JwtAuthGuard, RolesGuard } from 'auth';
import { HealthModule } from './health/health.module.js';
import { IdentityModule } from './identity/identity.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { CreateUsers1765670400000 } from './migrations/1765670400000-CreateUsers.js';
import { UniqueSteam64Id1765756800000 } from './migrations/1765756800000-UniqueSteam64Id.js';
import { CreateOutboxEvents1798664400000 } from './migrations/1798664400000-CreateOutboxEvents.js';
import { AddDisplayName1798880400000 } from './migrations/1798880400000-AddDisplayName.js';
import { OutboxEvent } from './outbox/outbox-event.entity.js';
import { User } from './users/user.entity.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        // One connection string, e.g. postgresql://user:password@host:5432/user_service.
        // In Kubernetes it comes from the user-service-db Secret (same as stats-service).
        url: config.getOrThrow<string>('DATABASE_URL'), // fail fast if missing
        entities: [User, OutboxEvent],
        migrations: [
          CreateUsers1765670400000,
          UniqueSteam64Id1765756800000,
          CreateOutboxEvents1798664400000,
          AddDisplayName1798880400000,
        ],
        migrationsRun: true,
        synchronize: false,
      }),
    }),
    AuthModule,
    MessagingModule,
    HealthModule,
    UsersModule,
    IdentityModule,
  ],
  providers: [
    // Global guards run in this order:
    // 1. Every route needs a valid Keycloak token unless it is marked @Public() (401).
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    // 2. Routes with @Roles(...) also need one of those Keycloak realm roles (403).
    { provide: APP_GUARD, useExisting: RolesGuard },
  ],
})
export class AppModule {}
