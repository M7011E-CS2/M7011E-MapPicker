import { Global, Inject, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from './redis.constants.js';

/**
 * One shared Redis connection for the whole service, injected with @Inject(REDIS_CLIENT).
 * Redis holds this service's only data (AGENTS.md rule 8: it must all be rebuildable).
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
          // Fail fast instead of queueing commands while Redis is down: a failing event
          // handler is nacked to the dead-letter queue instead of hanging.
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
          // ioredis keeps reconnecting in the background (default retryStrategy).
        });
        // Without an 'error' listener ioredis prints every connection error as unhandled.
        // Log only when the state changes (up → down), not on every reconnect attempt.
        let isDown = false;
        client.on('error', (error: Error & { code?: string }) => {
          if (!isDown) {
            logger.warn(`Redis unavailable (${error.code ?? error.message})`);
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
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** Close the connection on shutdown so the process can exit cleanly (e.g. on pod stop). */
  async onModuleDestroy(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect(); // quit fails when never connected; force-close instead
    }
  }
}
