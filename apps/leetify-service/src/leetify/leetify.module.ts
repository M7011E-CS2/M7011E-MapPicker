import { Module } from '@nestjs/common';
import { LeetifyClient } from './leetify.client.js';
import { LeetifyService } from './leetify.service.js';

/**
 * LeetifyClient talks HTTP to Leetify; LeetifyService adds the Redis cache.
 * Other code should use LeetifyService, so only the service is exported.
 * (CacheService comes from the global RedisCacheModule.)
 */
@Module({
  providers: [LeetifyClient, LeetifyService],
  exports: [LeetifyService],
})
export class LeetifyModule {}
