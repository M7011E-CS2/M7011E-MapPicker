import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { UsersModule } from './users/users.module.js';

/**
 * user-service: profile, Steam64 ID, consent and account deletion.
 * TODO: ConfigModule, TypeOrmModule, AuthModule + global JwtAuthGuard (see stats-service).
 */
@Module({
  imports: [HealthModule, UsersModule],
})
export class AppModule {}
