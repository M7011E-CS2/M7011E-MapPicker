import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health/health.controller.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { ParsingModule } from './parsing/parsing.module.js';

/**
 * demo-parser-service: takes demo.uploaded from the queue, downloads and parses the demo, and publishes
 * the players' stats as demo.parsed (or demo.failed). It has no database and no routes of its own.
 */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), MessagingModule, ParsingModule],
  controllers: [HealthController],
})
export class AppModule {}
