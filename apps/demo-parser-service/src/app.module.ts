import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health/health.controller.js';
import { MessagingModule } from './messaging/messaging.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), MessagingModule],
  controllers: [HealthController],
})
export class AppModule {}