import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from './cache.constants.js';
import { CacheService } from './cache.service.js';

/**
 * Provides one shared Redis connection and the CacheService around it.
 * Named RedisCacheModule (not CacheModule) to avoid confusion with Nest's @nestjs/cache-manager.
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logger = new Logger('Redis');
        const client = new Redis(config.getOrThrow<string>('REDIS_URL'), {
          // Fail fast instead of queueing commands while Redis is down, so a request
          // falls back to Leetify right away rather than hanging until Redis returns.
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
          // ioredis keeps reconnecting in the background (default retryStrategy).
        });
        // Without an 'error' listener ioredis prints every connection error as unhandled.
        // ioredis retries every few hundred ms while Redis is down, so log only when the
        // state changes (up → down), not on every failed attempt.
        let isDown = false;
        client.on('error', (error: Error & { code?: string }) => {
          if (!isDown) {
            // On "localhost" Node tries IPv6 and IPv4 and reports an AggregateError with an
            // empty message, so fall back to the error code (e.g. ECONNREFUSED).
            logger.warn(`Redis unavailable (${error.code ?? error.message}), falling back to Leetify`);
            isDown = true;
          }
        });
        client.on('ready', () => {
          logger.log('Connected to Redis');
          isDown = false;
        });
        return client;
      },
    },
    CacheService,
  ],
  exports: [CacheService],
})
export class RedisCacheModule {}
