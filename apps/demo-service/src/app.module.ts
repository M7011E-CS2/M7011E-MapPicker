import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule, JwtAuthGuard } from 'auth';
import { HealthController } from './health/health.controller.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { DemoUpload } from './demos/demo-upload.entity.js';
import { DemosModule } from './demos/demos.module.js';
import { EventsModule } from './events/events.module.js';
import { CreateDemoUploads1797810188309 } from './migrations/1797810188309-CreateDemoUploads.js';
import { AddPlayedAt1798578000000 } from './migrations/1798578000000-AddPlayedAt.js';
import { StorageModule } from './storage/storage.module.js';

/**
 * demo-service: hands out signed upload links for CS2 demos, tracks each parse job
 * (status, queue estimate) in its own Postgres database, and cleans up old files.
 * The file itself never passes through this service; demo-parser-service parses it.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('DATABASE_URL'),
        entities: [DemoUpload],
        migrations: [CreateDemoUploads1797810188309, AddPlayedAt1798578000000],
        migrationsRun: true,
        synchronize: false,
      }),
    }),
    // Opt in to the caller's Steam64 ID from the gateway: it owns the demos.
    AuthModule.forRoot({ gatewayIdentity: true }),
    MessagingModule,
    StorageModule,
    DemosModule,
    EventsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useExisting: JwtAuthGuard }],
})
export class AppModule {}