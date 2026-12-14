import { Nack } from '@golevelup/nestjs-rabbitmq';
import { PlayerStatsListener } from './player-stats.listener.js';
import type { PlayerStatsStore } from './player-stats.store.js';

const STEAM_ID = '76561198034202275';
const MAPS = [{ mapName: 'de_inferno', matches: 3, wins: 2, losses: 1, ties: 0 }];
const OCCURRED_AT = '2026-12-14T10:00:00.000Z';
const WINRATE_EVENT = {
  eventId: 'e1',
  occurredAt: OCCURRED_AT,
  steam64Id: STEAM_ID,
  maps: MAPS,
};

describe('PlayerStatsListener', () => {
  let store: { saveIfNewer: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  let listener: PlayerStatsListener;

  beforeEach(() => {
    store = { saveIfNewer: vi.fn(), delete: vi.fn() };
    listener = new PlayerStatsListener(store as unknown as PlayerStatsStore);
  });

  describe('map_winrate.updated', () => {
    it('stores the snapshot with occurredAt (epoch ms) as its version, and acks', async () => {
      store.saveIfNewer.mockResolvedValue(true);
      await expect(listener.handleMapWinrateUpdated(WINRATE_EVENT)).resolves.toBeUndefined();
      expect(store.saveIfNewer).toHaveBeenCalledWith(STEAM_ID, Date.parse(OCCURRED_AT), MAPS);
    });

    it('acks an older snapshot too (nothing to retry)', async () => {
      store.saveIfNewer.mockResolvedValue(false);
      await expect(listener.handleMapWinrateUpdated(WINRATE_EVENT)).resolves.toBeUndefined();
    });

    it('dead-letters an invalid message without touching Redis', async () => {
      const result = await listener.handleMapWinrateUpdated({ ...WINRATE_EVENT, steam64Id: 'nope' });
      expect(result).toBeInstanceOf(Nack);
      expect(store.saveIfNewer).not.toHaveBeenCalled();
    });

    it('throws on a Redis error, so the message is nacked', async () => {
      store.saveIfNewer.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(listener.handleMapWinrateUpdated(WINRATE_EVENT)).rejects.toThrow('ECONNREFUSED');
    });
  });

  describe('player.unlinked', () => {
    it('deletes the player copy and acks', async () => {
      await expect(
        listener.handlePlayerUnlinked({ eventId: 'e2', occurredAt: '2026-12-14T10:00:00.000Z', steam64Id: STEAM_ID }),
      ).resolves.toBeUndefined();
      expect(store.delete).toHaveBeenCalledWith(STEAM_ID);
    });

    it('dead-letters an invalid message', async () => {
      const result = await listener.handlePlayerUnlinked({ eventId: 'e2' });
      expect(result).toBeInstanceOf(Nack);
      expect(store.delete).not.toHaveBeenCalled();
    });
  });
});
