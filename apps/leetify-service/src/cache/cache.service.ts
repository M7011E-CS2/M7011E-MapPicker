import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from './cache.constants.js';

/**
 * Small JSON cache on top of Redis.
 *
 * Redis is only a cache here (AGENTS.md rule 8): every value can be fetched again from Leetify.
 * So a Redis failure must never break a request. Every method catches Redis errors, logs a
 * warning and behaves like a cache miss / no-op, and the caller falls back to Leetify.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** Returns the cached value, or null on miss, Redis error or unreadable value. */
  async get<T>(key: string): Promise<T | null> {
    let raw: string | null;
    try {
      raw = await this.redis.get(key);
    } catch (error) {
      this.logger.warn(`Redis GET failed, treating as cache miss: ${String(error)}`);
      return null;
    }
    if (raw === null) {
      return null;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      this.logger.warn(`Cached value for ${key} is not valid JSON, treating as cache miss`);
      return null;
    }
  }

  /** Stores the value as JSON with a TTL. EX makes Redis delete it after ttlSeconds. */
  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.warn(`Redis SET failed, value not cached: ${String(error)}`);
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.redis.del(key);
    } catch (error) {
      this.logger.warn(`Redis DEL failed: ${String(error)}`);
    }
  }

  /** Used by /health. True when Redis answers PING. */
  async isHealthy(): Promise<boolean> {
    try {
      return (await this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  /** Close the connection on shutdown so the process can exit cleanly (e.g. on pod stop). */
  async onModuleDestroy(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect(); // quit fails when never connected; force-close instead
    }
  }
}
