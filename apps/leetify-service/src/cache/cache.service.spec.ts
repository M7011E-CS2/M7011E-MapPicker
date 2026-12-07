import type { Redis } from 'ioredis';
import { CacheService } from './cache.service.js';

/** Fake Redis client: only the methods CacheService uses. */
function fakeRedis() {
  return {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    ping: vi.fn(),
    quit: vi.fn(),
    disconnect: vi.fn(),
  };
}

describe('CacheService', () => {
  let redis: ReturnType<typeof fakeRedis>;
  let cache: CacheService;

  beforeEach(() => {
    redis = fakeRedis();
    cache = new CacheService(redis as unknown as Redis);
  });

  describe('get', () => {
    it('returns the parsed JSON value on a hit', async () => {
      redis.get.mockResolvedValue('{"name":"s1mple"}');
      await expect(cache.get('k')).resolves.toEqual({ name: 's1mple' });
      expect(redis.get).toHaveBeenCalledWith('k');
    });

    it('returns null on a miss', async () => {
      redis.get.mockResolvedValue(null);
      await expect(cache.get('k')).resolves.toBeNull();
    });

    it('returns null (cache miss) when Redis is down instead of throwing', async () => {
      redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(cache.get('k')).resolves.toBeNull();
    });

    it('returns null when the stored value is not valid JSON', async () => {
      redis.get.mockResolvedValue('not json{');
      await expect(cache.get('k')).resolves.toBeNull();
    });
  });

  describe('set', () => {
    it('stores JSON with an EX ttl', async () => {
      redis.set.mockResolvedValue('OK');
      await cache.set('k', { a: 1 }, 600);
      expect(redis.set).toHaveBeenCalledWith('k', '{"a":1}', 'EX', 600);
    });

    it('does not throw when Redis is down', async () => {
      redis.set.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(cache.set('k', 1, 60)).resolves.toBeUndefined();
    });
  });

  describe('del', () => {
    it('deletes the key', async () => {
      redis.del.mockResolvedValue(1);
      await cache.del('k');
      expect(redis.del).toHaveBeenCalledWith('k');
    });

    it('does not throw when Redis is down', async () => {
      redis.del.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(cache.del('k')).resolves.toBeUndefined();
    });
  });

  describe('isHealthy', () => {
    it('is true when Redis answers PONG', async () => {
      redis.ping.mockResolvedValue('PONG');
      await expect(cache.isHealthy()).resolves.toBe(true);
    });

    it('is false when PING fails', async () => {
      redis.ping.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(cache.isHealthy()).resolves.toBe(false);
    });
  });

  describe('onModuleDestroy', () => {
    it('quits the connection', async () => {
      redis.quit.mockResolvedValue('OK');
      await cache.onModuleDestroy();
      expect(redis.quit).toHaveBeenCalled();
      expect(redis.disconnect).not.toHaveBeenCalled();
    });

    it('force-disconnects when quit fails', async () => {
      redis.quit.mockRejectedValue(new Error('Connection is closed'));
      await cache.onModuleDestroy();
      expect(redis.disconnect).toHaveBeenCalled();
    });
  });
});
