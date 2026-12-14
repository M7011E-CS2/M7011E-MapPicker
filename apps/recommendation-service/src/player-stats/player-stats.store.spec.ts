import type { Redis } from 'ioredis';
import { PlayerStatsStore } from './player-stats.store.js';

const A = '76561198034202275';
const B = '76561198000000001';
const INFERNO = { mapName: 'de_inferno', matches: 3, wins: 2, losses: 1, ties: 0 };

describe('PlayerStatsStore', () => {
  let redis: { eval: ReturnType<typeof vi.fn>; hget: ReturnType<typeof vi.fn>; del: ReturnType<typeof vi.fn>; ping: ReturnType<typeof vi.fn> };
  let store: PlayerStatsStore;

  beforeEach(() => {
    redis = { eval: vi.fn(), hget: vi.fn(), del: vi.fn(), ping: vi.fn() };
    store = new PlayerStatsStore(redis as unknown as Redis);
  });

  describe('saveIfNewer', () => {
    it('runs the compare-and-set script with key, version and JSON maps', async () => {
      redis.eval.mockResolvedValue(1);
      await expect(store.saveIfNewer(A, 42, [INFERNO])).resolves.toBe(true);
      expect(redis.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('HSET'"),
        1,
        `recommendation:player-stats:${A}`,
        42,
        JSON.stringify([INFERNO]),
      );
    });

    it('only skips strictly older versions (equal ones are written again)', async () => {
      redis.eval.mockResolvedValue(1);
      await store.saveIfNewer(A, 1, []);
      expect(redis.eval.mock.calls[0][0]).toContain('tonumber(current) > tonumber(ARGV[1])');
    });

    it('returns false when the script skipped an older version', async () => {
      redis.eval.mockResolvedValue(0);
      await expect(store.saveIfNewer(A, 1, [])).resolves.toBe(false);
    });

    it('passes Redis errors on (the listener nacks the message)', async () => {
      redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(store.saveIfNewer(A, 1, [])).rejects.toThrow('ECONNREFUSED');
    });
  });

  describe('getMany', () => {
    it('returns stored players and leaves out players with no data', async () => {
      redis.hget.mockImplementation((key: string) =>
        Promise.resolve(key.endsWith(A) ? JSON.stringify([INFERNO]) : null),
      );
      const result = await store.getMany([A, B]);
      expect(result.get(A)).toEqual([INFERNO]);
      expect(result.has(B)).toBe(false);
    });

    it('asks Redis once per player even if an id is repeated', async () => {
      redis.hget.mockResolvedValue('[]');
      const result = await store.getMany([A, A]);
      expect(redis.hget).toHaveBeenCalledTimes(1);
      expect(result.get(A)).toEqual([]);
    });
  });

  it('delete removes the player key', async () => {
    await store.delete(A);
    expect(redis.del).toHaveBeenCalledWith(`recommendation:player-stats:${A}`);
  });

  it('isHealthy is false when PING fails', async () => {
    redis.ping.mockRejectedValue(new Error('down'));
    await expect(store.isHealthy()).resolves.toBe(false);
  });
});
