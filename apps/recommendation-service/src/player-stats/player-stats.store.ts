import { Inject, Injectable } from '@nestjs/common';
import type { MapStatsSnapshot } from 'contracts';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constants.js';

/**
 * Lua script, run atomically inside Redis: store the snapshot unless the stored one is newer.
 * Doing the compare and the write in one step means two pods handling two events for the
 * same player at the same time can never let the older one win.
 *
 * Equal versions are written: a redelivered event writes the same data again (harmless), and
 * two different snapshots with the same millisecond timestamp can't be ordered anyway.
 *
 * KEYS[1] = hash key · ARGV[1] = version · ARGV[2] = maps as JSON
 * Returns 1 when stored, 0 when skipped (older version).
 */
const SAVE_IF_NEWER = `
local current = redis.call('HGET', KEYS[1], 'version')
if current and tonumber(current) > tonumber(ARGV[1]) then
  return 0
end
redis.call('HSET', KEYS[1], 'version', ARGV[1], 'maps', ARGV[2])
return 1
`;

/**
 * Redis copy of each player's per-map totals, fed by `map_winrate.updated` events.
 * stats-service owns the data; this is a read model (AGENTS.md rule 8).
 *
 * One hash per player: `recommendation:player-stats:<steam64Id>` → { version, maps (JSON) },
 * where version is the event's occurredAt in epoch ms.
 * The `recommendation:` prefix keeps our keys apart from leetify-service's in the shared Redis.
 * No TTL: nothing would refill an expired key until the player's stats change again.
 */
@Injectable()
export class PlayerStatsStore {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** Returns true when stored, false when a newer version is already there. */
  async saveIfNewer(steam64Id: string, version: number, maps: MapStatsSnapshot[]): Promise<boolean> {
    const stored = await this.redis.eval(SAVE_IF_NEWER, 1, this.key(steam64Id), version, JSON.stringify(maps));
    return stored === 1;
  }

  /**
   * Per-map stats for several players (e.g. everyone in a lobby).
   * Players with nothing stored are left out of the result, so the caller can tell
   * "no data yet" apart from "has data but never played any map" (an empty array).
   */
  async getMany(steam64Ids: string[]): Promise<Map<string, MapStatsSnapshot[]>> {
    const unique = [...new Set(steam64Ids)];
    const values = await Promise.all(unique.map((id) => this.redis.hget(this.key(id), 'maps')));
    const result = new Map<string, MapStatsSnapshot[]>();
    unique.forEach((id, i) => {
      const raw = values[i];
      if (raw !== null) {
        result.set(id, JSON.parse(raw) as MapStatsSnapshot[]);
      }
    });
    return result;
  }

  async delete(steam64Id: string): Promise<void> {
    await this.redis.del(this.key(steam64Id));
  }

  /** Used by /health. True when Redis answers PING. */
  async isHealthy(): Promise<boolean> {
    try {
      return (await this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  private key(steam64Id: string): string {
    return `recommendation:player-stats:${steam64Id}`;
  }
}
