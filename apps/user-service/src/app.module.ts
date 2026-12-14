import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule, JwtAuthGuard } from 'auth';
import { HealthModule } from './health/health.module.js';
import { CreateUsers1765670400000 } from './migrations/1765670400000-CreateUsers.js';
import { UniqueSteam64Id1765756800000 } from './migrations/1765756800000-UniqueSteam64Id.js';
import { User } from './users/user.entity.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.getOrThrow<string>('DB_HOST'), 
        port: Number(config.getOrThrow<string>('DB_PORT')),
        username: config.getOrThrow<string>('DB_USER'),
        password: config.getOrThrow<string>('DB_PASSWORD'),
        database: config.getOrThrow<string>('DB_NAME'),
        entities: [User],
        migrations: [CreateUsers1765670400000, UniqueSteam64Id1765756800000],
        migrationsRun: true,
        synchronize: false,
      }),
    }),
    AuthModule,
    HealthModule,
    UsersModule,
  ],
  providers: [
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
  ],
})
export class AppModule {}
