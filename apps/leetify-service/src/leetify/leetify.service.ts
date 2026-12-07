import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache/cache.service.js';
import { LeetifyClient } from './leetify.client.js';
import type { LeetifyMatch, LeetifyProfile } from './leetify.types.js';

/**
 * Leetify data with a Redis cache in front (cache-aside pattern):
 *   1. look in Redis
 *   2. on a miss, call Leetify and store the result with a TTL
 *   3. return the data
 * Errors from Leetify (404, unavailable) are passed on and never cached.
 */
@Injectable()
export class LeetifyService {
  private readonly logger = new Logger(LeetifyService.name);
  private readonly ttl: { profile: number; matches: number; match: number };

  constructor(
    private readonly client: LeetifyClient,
    private readonly cache: CacheService,
    config: ConfigService,
  ) {
    // TTLs in seconds, configurable per environment.
    this.ttl = {
      profile: Number(config.get<string>('CACHE_TTL_PROFILE_SECONDS', '600')), // 10 min
      matches: Number(config.get<string>('CACHE_TTL_MATCHES_SECONDS', '300')), // 5 min
      match: Number(config.get<string>('CACHE_TTL_MATCH_SECONDS', '604800')), // 7 days: a finished match never changes
    };
  }

  getProfile(steam64Id: string): Promise<LeetifyProfile> {
    return this.cached(`leetify:profile:${steam64Id}`, this.ttl.profile, () =>
      this.client.getProfile(steam64Id),
    );
  }

  getProfileMatches(steam64Id: string): Promise<LeetifyMatch[]> {
    return this.cached(`leetify:matches:${steam64Id}`, this.ttl.matches, () =>
      this.client.getProfileMatches(steam64Id),
    );
  }

  getMatch(gameId: string): Promise<LeetifyMatch> {
    return this.cached(`leetify:match:${gameId}`, this.ttl.match, () => this.client.getMatch(gameId));
  }

  /** The cache-aside logic, shared by all three methods. */
  private async cached<T>(key: string, ttlSeconds: number, fetchFromLeetify: () => Promise<T>): Promise<T> {
    const hit = await this.cache.get<T>(key);
    if (hit !== null) {
      this.logger.debug(`cache hit ${key.split(':')[1]}`); // log only the type, not the Steam ID
      return hit;
    }
    const fresh = await fetchFromLeetify(); // throws on 404/unavailable → nothing is cached
    await this.cache.set(key, fresh, ttlSeconds);
    return fresh;
  }
}
