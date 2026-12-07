import { ConfigService } from '@nestjs/config';
import type { CacheService } from '../cache/cache.service.js';
import type { LeetifyClient } from './leetify.client.js';
import { LeetifyNotFoundError } from './leetify.errors.js';
import { LeetifyService } from './leetify.service.js';

const STEAM_ID = '76561198034202275';

describe('LeetifyService (cache-aside)', () => {
  let client: { getProfile: ReturnType<typeof vi.fn>; getProfileMatches: ReturnType<typeof vi.fn>; getMatch: ReturnType<typeof vi.fn> };
  let cache: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> };
  let service: LeetifyService;

  beforeEach(() => {
    client = { getProfile: vi.fn(), getProfileMatches: vi.fn(), getMatch: vi.fn() };
    cache = { get: vi.fn().mockResolvedValue(null), set: vi.fn().mockResolvedValue(undefined) };
    const config = new ConfigService({
      CACHE_TTL_PROFILE_SECONDS: '600',
      CACHE_TTL_MATCHES_SECONDS: '300',
      CACHE_TTL_MATCH_SECONDS: '604800',
    });
    service = new LeetifyService(
      client as unknown as LeetifyClient,
      cache as unknown as CacheService,
      config,
    );
  });

  it('cache hit → returns cached value and does not call Leetify', async () => {
    cache.get.mockResolvedValue({ name: 'cached' });

    await expect(service.getProfile(STEAM_ID)).resolves.toEqual({ name: 'cached' });
    expect(cache.get).toHaveBeenCalledWith(`leetify:profile:${STEAM_ID}`);
    expect(client.getProfile).not.toHaveBeenCalled();
    expect(cache.set).not.toHaveBeenCalled();
  });

  it('cache miss → calls Leetify and caches the profile for 600 s', async () => {
    client.getProfile.mockResolvedValue({ name: 'fresh' });

    await expect(service.getProfile(STEAM_ID)).resolves.toEqual({ name: 'fresh' });
    expect(client.getProfile).toHaveBeenCalledWith(STEAM_ID);
    expect(cache.set).toHaveBeenCalledWith(`leetify:profile:${STEAM_ID}`, { name: 'fresh' }, 600);
  });

  it('cache miss on matches → uses the matches key and 300 s TTL', async () => {
    client.getProfileMatches.mockResolvedValue([{ id: 'm1' }]);

    await service.getProfileMatches(STEAM_ID);
    expect(cache.set).toHaveBeenCalledWith(`leetify:matches:${STEAM_ID}`, [{ id: 'm1' }], 300);
  });

  it('cache miss on a single match → uses the match key and 7 day TTL', async () => {
    client.getMatch.mockResolvedValue({ id: 'm1' });

    await service.getMatch('m1');
    expect(client.getMatch).toHaveBeenCalledWith('m1');
    expect(cache.set).toHaveBeenCalledWith('leetify:match:m1', { id: 'm1' }, 604800);
  });

  it('Leetify error → error is passed on and nothing is cached', async () => {
    client.getProfile.mockRejectedValue(new LeetifyNotFoundError('/v3/profile'));

    await expect(service.getProfile(STEAM_ID)).rejects.toBeInstanceOf(LeetifyNotFoundError);
    expect(cache.set).not.toHaveBeenCalled();
  });

  it('uses default TTLs when none are configured', async () => {
    service = new LeetifyService(
      client as unknown as LeetifyClient,
      cache as unknown as CacheService,
      new ConfigService({}),
    );
    client.getProfile.mockResolvedValue({});

    await service.getProfile(STEAM_ID);
    expect(cache.set).toHaveBeenCalledWith(`leetify:profile:${STEAM_ID}`, {}, 600);
  });
});
