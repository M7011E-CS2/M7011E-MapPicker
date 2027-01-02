import { AmqpConnection, Nack } from '@golevelup/nestjs-rabbitmq';
import { EXCHANGE, Events, type ImportRequestedEvent } from 'contracts';
import { LeetifyNotFoundError, LeetifyUnavailableError } from '../leetify/leetify.errors.js';
import type { LeetifyService } from '../leetify/leetify.service.js';
import { ImportRequestedListener } from './import-requested.listener.js';

const event: ImportRequestedEvent = {
  eventId: 'evt-1',
  occurredAt: '2026-12-07T12:00:00.000Z',
  userId: 'b6f1c7e2-0000-4000-8000-000000000001',
  steam64Id: '76561198034202275',
};

/** Shape of a real Leetify profile (values from s1mple's profile). */
const profile = {
  steam64_id: '76561198034202275',
  name: 's1mple',
  winrate: 0.4333,
  total_matches: 3662,
  ranks: {
    leetify: 2.68,
    premier: 26235,
    faceit: 10,
    faceit_elo: 3555,
    wingman: 18,
    renown: 12000,
    competitive: [{ map_name: 'de_inferno', rank: 17 }],
  },
  rating: { aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ct_leetify: 0.05, t_leetify: 0.02 },
};

/** Shape of an element of GET /v3/profile/matches (only this player's stats entry). */
function leetifyMatch(id: string, ownScore: number, otherScore: number, steam64Id = event.steam64Id) {
  return {
    id,
    finished_at: '2026-12-01T20:15:00.000Z',
    data_source: 'matchmaking',
    map_name: 'de_inferno',
    has_banned_player: false,
    team_scores: [
      { team_number: 2, score: ownScore },
      { team_number: 3, score: otherScore },
    ],
    stats: [
      {
        steam64_id: steam64Id,
        name: 's1mple',
        initial_team_number: 2,
        rounds_won: ownScore,
        rounds_lost: otherScore,
        total_kills: 24,
        total_deaths: 15,
        leetify_rating: 0.0712,
      },
    ],
  };
}

describe('ImportRequestedListener', () => {
  let leetify: { getProfile: ReturnType<typeof vi.fn>; getProfileMatches: ReturnType<typeof vi.fn> };
  let amqp: { publish: ReturnType<typeof vi.fn> };
  let listener: ImportRequestedListener;

  beforeEach(() => {
    // Default: the player has no recent matches, so matches.imported is not published.
    leetify = { getProfile: vi.fn(), getProfileMatches: vi.fn().mockResolvedValue([]) };
    amqp = { publish: vi.fn().mockResolvedValue(true) };
    listener = new ImportRequestedListener(
      leetify as unknown as LeetifyService,
      amqp as unknown as AmqpConnection,
    );
  });

  /** The routing keys published, in order. */
  const publishedKeys = () => amqp.publish.mock.calls.map(([, routingKey]) => routingKey);

  it('fetches the profile and publishes profile.imported (persistent)', async () => {
    leetify.getProfile.mockResolvedValue(profile);

    await expect(listener.handle(event)).resolves.toBeUndefined(); // undefined = ack

    expect(leetify.getProfile).toHaveBeenCalledWith(event.steam64Id);
    expect(amqp.publish).toHaveBeenCalledWith(
      EXCHANGE,
      Events.ProfileImported,
      expect.objectContaining({
        userId: event.userId,
        steam64Id: event.steam64Id,
        winrate: 0.4333,
        totalMatches: 3662,
        ranks: {
          premier: 26235,
          faceit: 10,
          faceitElo: 3555,
          leetify: 2.68,
          wingman: 18,
          renown: 12000,
          competitive: [{ mapName: 'de_inferno', rank: 17 }],
        },
        skillRatings: {
          aim: 92.1,
          positioning: 61.4,
          utility: 55.2,
          clutch: 0.14,
          opening: 0.03,
          ctLeetify: 0.05,
          tLeetify: 0.02,
        },
      }),
      { persistent: true },
    );
  });

  it('publishes a new eventId and does not leak the player name', async () => {
    leetify.getProfile.mockResolvedValue(profile);

    await listener.handle(event);

    const published = amqp.publish.mock.calls[0][2];
    expect(published.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(published.eventId).not.toBe(event.eventId);
    expect(JSON.stringify(published)).not.toContain('s1mple');
  });

  it('keeps null ranks as null (player without Premier/FACEIT)', async () => {
    leetify.getProfile.mockResolvedValue({
      ...profile,
      ranks: { leetify: 1.1, premier: null, faceit: null, faceit_elo: null },
      rating: undefined,
    });

    await listener.handle(event);

    expect(amqp.publish.mock.calls[0][2].ranks).toEqual({
      premier: null,
      faceit: null,
      faceitElo: null,
      leetify: 1.1,
      wingman: null, renown: null, competitive: [],
    });
    expect(amqp.publish.mock.calls[0][2].skillRatings).toBeNull(); // e.g. private profile
  });

  describe('matches.imported', () => {
    it('publishes the recent matches after profile.imported, with the same occurredAt', async () => {
      leetify.getProfile.mockResolvedValue(profile);
      leetify.getProfileMatches.mockResolvedValue([leetifyMatch('m1', 13, 7), leetifyMatch('m2', 5, 13)]);

      await expect(listener.handle(event)).resolves.toBeUndefined();

      expect(leetify.getProfileMatches).toHaveBeenCalledWith(event.steam64Id);
      expect(publishedKeys()).toEqual([Events.ProfileImported, Events.MatchesImported, Events.TeammatesImported]);
      const [profileCall, matchesCall] = amqp.publish.mock.calls;
      expect(profileCall[1]).toBe(Events.ProfileImported);
      expect(matchesCall[0]).toBe(EXCHANGE);
      expect(matchesCall[1]).toBe(Events.MatchesImported);
      expect(matchesCall[3]).toEqual({ persistent: true });
      expect(matchesCall[2]).toEqual(
        expect.objectContaining({
          userId: event.userId,
          steam64Id: event.steam64Id,
          occurredAt: profileCall[2].occurredAt,
          matches: [
            expect.objectContaining({ matchId: 'm1', mapName: 'de_inferno', outcome: 'win' }),
            expect.objectContaining({ matchId: 'm2', outcome: 'loss' }),
          ],
        }),
      );
      expect(matchesCall[2].eventId).not.toBe(profileCall[2].eventId);
    });

    it('does not leak the player name in matches.imported', async () => {
      leetify.getProfile.mockResolvedValue(profile);
      leetify.getProfileMatches.mockResolvedValue([leetifyMatch('m1', 13, 7)]);

      await listener.handle(event);

      expect(JSON.stringify(amqp.publish.mock.calls[1][2])).not.toContain('s1mple');
    });

    it('skips matches it cannot map (no stats entry for this player)', async () => {
      leetify.getProfile.mockResolvedValue(profile);
      leetify.getProfileMatches.mockResolvedValue([
        leetifyMatch('m1', 13, 7),
        leetifyMatch('m2', 13, 7, '76561198000000000'),
      ]);

      await listener.handle(event);

      expect(amqp.publish.mock.calls[1][2].matches).toHaveLength(1);
      expect(amqp.publish.mock.calls[1][2].matches[0].matchId).toBe('m1');
    });

    it('is not published when the player has no matches', async () => {
      leetify.getProfile.mockResolvedValue(profile);

      await listener.handle(event);

      expect(publishedKeys()).toEqual([Events.ProfileImported, Events.TeammatesImported]);
    });

    it('match list not found (404) → still imports the profile', async () => {
      leetify.getProfile.mockResolvedValue(profile);
      leetify.getProfileMatches.mockRejectedValue(new LeetifyNotFoundError('/v3/profile/matches'));

      await expect(listener.handle(event)).resolves.toBeUndefined();
      expect(publishedKeys()).toEqual([Events.ProfileImported, Events.TeammatesImported]);
    });
  });

  describe('teammates.imported', () => {
    it('is published last, from the profile response, with the same occurredAt', async () => {
      leetify.getProfile.mockResolvedValue({
        ...profile,
        recent_teammates: [
          { steam64_id: '76561198000000001', recent_matches_count: 11 },
          { steam64_id: 'not-an-id', recent_matches_count: 4 },
        ],
      });
      leetify.getProfileMatches.mockResolvedValue([leetifyMatch('m1', 13, 7)]);

      await expect(listener.handle(event)).resolves.toBeUndefined();

      expect(amqp.publish).toHaveBeenLastCalledWith(
        EXCHANGE,
        Events.TeammatesImported,
        {
          eventId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          occurredAt: amqp.publish.mock.calls[0][2].occurredAt,
          userId: event.userId,
          steam64Id: event.steam64Id,
          teammates: [{ steam64Id: '76561198000000001', matches: 11 }],
        },
        { persistent: true },
      );
      expect(leetify.getProfile).toHaveBeenCalledTimes(1); // no extra request to Leetify
    });

    it('is published with an empty list when Leetify sent no teammates', async () => {
      leetify.getProfile.mockResolvedValue(profile);

      await listener.handle(event);

      expect(amqp.publish.mock.lastCall?.[1]).toBe(Events.TeammatesImported);
      expect(amqp.publish.mock.lastCall?.[2].teammates).toEqual([]);
    });
  });

  describe('failures', () => {
    it('match list unavailable → throws before publishing anything (no half import)', async () => {
      leetify.getProfile.mockResolvedValue(profile);
      leetify.getProfileMatches.mockRejectedValue(new LeetifyUnavailableError('429 after 3 attempts'));

      await expect(listener.handle(event)).rejects.toBeInstanceOf(LeetifyUnavailableError);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it.each([
      ['steam64Id too short', { ...event, steam64Id: '123' }],
      ['steam64Id not digits', { ...event, steam64Id: '7656119803420227x' }],
      ['steam64Id missing', { ...event, steam64Id: undefined }],
      ['userId missing', { ...event, userId: '' }],
    ])('invalid message (%s) → Nack without requeue (dead-letter), no Leetify call', async (_, bad) => {
      const result = await listener.handle(bad as unknown as ImportRequestedEvent);

      expect(result).toBeInstanceOf(Nack);
      expect((result as Nack).requeue).toBe(false);
      expect(leetify.getProfile).not.toHaveBeenCalled();
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('player not found on Leetify → ack without publishing', async () => {
      leetify.getProfile.mockRejectedValue(new LeetifyNotFoundError('/v3/profile'));

      await expect(listener.handle(event)).resolves.toBeUndefined();
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('Leetify unavailable → throws so the message is nacked to the dead-letter queue', async () => {
      leetify.getProfile.mockRejectedValue(new LeetifyUnavailableError('429 after 3 attempts'));

      await expect(listener.handle(event)).rejects.toBeInstanceOf(LeetifyUnavailableError);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('publish fails → throws so the message is not acked as done', async () => {
      leetify.getProfile.mockResolvedValue(profile);
      amqp.publish.mockRejectedValue(new Error('channel closed'));

      await expect(listener.handle(event)).rejects.toThrow('channel closed');
    });
  });
});
