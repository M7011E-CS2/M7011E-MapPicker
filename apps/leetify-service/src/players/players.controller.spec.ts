import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { LeetifyNotFoundError, LeetifyUnavailableError } from '../leetify/leetify.errors.js';
import type { LeetifyService } from '../leetify/leetify.service.js';
import { PlayersController } from './players.controller.js';

const STEAM_ID = '76561198034202275';

describe('PlayersController', () => {
  let leetify: { getProfile: ReturnType<typeof vi.fn> };
  let controller: PlayersController;

  beforeEach(() => {
    leetify = { getProfile: vi.fn() };
    controller = new PlayersController(leetify as unknown as LeetifyService);
  });

  it('returns the profile in our camelCase shape', async () => {
    leetify.getProfile.mockResolvedValue({
      steam64_id: STEAM_ID,
      name: 's1mple',
      winrate: 0.4333,
      total_matches: 3662,
      ranks: { leetify: 2.68, premier: 26235, faceit: 10, faceit_elo: 3555 },
    });

    await expect(controller.getProfile({ steam64Id: STEAM_ID })).resolves.toEqual({
      name: 's1mple',
      winrate: 0.4333,
      totalMatches: 3662,
      ranks: { premier: 26235, faceit: 10, faceitElo: 3555, leetify: 2.68, wingman: null, renown: null, competitive: [] },
    });
    expect(leetify.getProfile).toHaveBeenCalledWith(STEAM_ID);
  });

  it('player not on Leetify → 404', async () => {
    leetify.getProfile.mockRejectedValue(new LeetifyNotFoundError('/v3/profile'));
    await expect(controller.getProfile({ steam64Id: STEAM_ID })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('Leetify unavailable → 503', async () => {
    leetify.getProfile.mockRejectedValue(new LeetifyUnavailableError('429'));
    await expect(controller.getProfile({ steam64Id: STEAM_ID })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('unexpected error → passed on (500)', async () => {
    leetify.getProfile.mockRejectedValue(new TypeError('boom'));
    await expect(controller.getProfile({ steam64Id: STEAM_ID })).rejects.toBeInstanceOf(TypeError);
  });
});
