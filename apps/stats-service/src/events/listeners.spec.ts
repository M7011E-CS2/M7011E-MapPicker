import { type AmqpConnection, Nack } from '@golevelup/nestjs-rabbitmq';
import { Logger } from '@nestjs/common';
import { EXCHANGE, Events } from 'contracts';
import type { ImportedMatch, MatchesImportedEvent, PlayerUnlinkedEvent, ProfileImportedEvent } from 'contracts';
import { demoParsed } from '../../test/demo-parsed.fixture.js';
import type { StatsService } from '../stats/stats.service.js';
import { DemoParsedListener } from './demo-parsed.listener.js';
import { MatchesImportedListener } from './matches-imported.listener.js';
import { ProfileImportedListener } from './profile-imported.listener.js';
import { PlayerLinkedListener } from './player-linked.listener.js';
import { PlayerUnlinkedListener } from './player-unlinked.listener.js';

const USER_ID = 'b6f1c7e2-0000-4000-8000-000000000001';
const STEAM64_ID = '76561198034202275';

const profileEvent: ProfileImportedEvent = {
  eventId: 'evt-1',
  occurredAt: '2026-12-08T12:00:00.000Z',
  userId: USER_ID,
  steam64Id: STEAM64_ID,
  winrate: 0.4333,
  totalMatches: 3662,
  ranks: { premier: 26235, faceit: 10, faceitElo: 3555, leetify: 2.68 },
};

const match: ImportedMatch = {
  matchId: 'm1',
  finishedAt: '2026-12-01T20:15:00.000Z',
  mapName: 'de_inferno',
  dataSource: 'matchmaking',
  outcome: 'win',
  roundsWon: 13,
  roundsLost: 7,
  kills: 24,
  deaths: 15,
  leetifyRating: 0.0712,
};

const matchesEvent: MatchesImportedEvent = {
  eventId: 'evt-2',
  occurredAt: '2026-12-08T12:00:00.000Z',
  userId: USER_ID,
  steam64Id: STEAM64_ID,
  matches: [match],
};

/** Expect "send to the dead-letter queue, don't retry" and no database call. */
function expectDeadLettered(result: unknown, dbCall: ReturnType<typeof vi.fn>) {
  expect(result).toBeInstanceOf(Nack);
  expect((result as Nack).requeue).toBe(false);
  expect(dbCall).not.toHaveBeenCalled();
}

describe('event listeners', () => {
  let stats: {
    upsertProfile: ReturnType<typeof vi.fn>;
    addMatches: ReturnType<typeof vi.fn>;
    deletePlayer: ReturnType<typeof vi.fn>;
    mapSnapshots: ReturnType<typeof vi.fn>;
    addDemoMatch: ReturnType<typeof vi.fn>;
    registerPlayer: ReturnType<typeof vi.fn>;
  };
  let amqp: { publish: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    stats = {
      upsertProfile: vi.fn().mockResolvedValue(true),
      addMatches: vi.fn().mockResolvedValue(undefined),
      deletePlayer: vi.fn().mockResolvedValue(undefined),
      addDemoMatch: vi.fn().mockResolvedValue(2),
      registerPlayer: vi.fn().mockResolvedValue(undefined),
      mapSnapshots: vi.fn().mockResolvedValue([{ mapName: 'de_inferno', matches: 1, wins: 1, losses: 0, ties: 0 }]),
    };
    amqp = { publish: vi.fn().mockResolvedValue(true) };
  });

  describe('ProfileImportedListener', () => {
    const listener = () => new ProfileImportedListener(stats as unknown as StatsService);

    it('stores the profile and acks', async () => {
      await expect(listener().handle(profileEvent)).resolves.toBeUndefined();
      expect(stats.upsertProfile).toHaveBeenCalledWith(profileEvent);
    });

    it('acks an older event that changed nothing (out-of-order delivery)', async () => {
      stats.upsertProfile.mockResolvedValue(false);
      await expect(listener().handle(profileEvent)).resolves.toBeUndefined();
    });

    it('keeps null ranks (player without Premier/FACEIT)', async () => {
      const event = { ...profileEvent, ranks: { premier: null, faceit: null, faceitElo: null, leetify: 1.1 } };
      await expect(listener().handle(event)).resolves.toBeUndefined();
      expect(stats.upsertProfile).toHaveBeenCalledWith(event);
    });

    it('accepts the new optional fields (ranks per map, skill ratings)', async () => {
      const event = {
        ...profileEvent,
        ranks: { ...profileEvent.ranks, wingman: 18, renown: null, competitive: [{ mapName: 'de_inferno', rank: 17 }] },
        skillRatings: { aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: null, ctLeetify: 0.05, tLeetify: 0.02 },
      };
      await expect(listener().handle(event)).resolves.toBeUndefined();
      expect(stats.upsertProfile).toHaveBeenCalledWith(event);
    });

    it('accepts skillRatings: null (Leetify sent none)', async () => {
      await expect(listener().handle({ ...profileEvent, skillRatings: null })).resolves.toBeUndefined();
    });

    it.each([
      ['not an object', 'hello'],
      ['null', null],
      ['steam64Id missing (older publisher)', { ...profileEvent, steam64Id: undefined }],
      ['steam64Id too short', { ...profileEvent, steam64Id: '7656119803420227' }],
      ['steam64Id as a number (loses precision)', { ...profileEvent, steam64Id: Number(STEAM64_ID) }],
      ['steam64Id with the wrong prefix', { ...profileEvent, steam64Id: '12345678901234567' }],
      ['winrate above 1', { ...profileEvent, winrate: 43.33 }],
      ['totalMatches negative', { ...profileEvent, totalMatches: -1 }],
      ['ranks missing', { ...profileEvent, ranks: undefined }],
      ['rank not a number', { ...profileEvent, ranks: { ...profileEvent.ranks, premier: '26235' } }],
      ['occurredAt not a date', { ...profileEvent, occurredAt: 'yesterday' }],
      ['eventId missing (key of the history)', { ...profileEvent, eventId: undefined }],
      ['eventId too long for the column', { ...profileEvent, eventId: 'x'.repeat(65) }],
      ['wingman not a number', { ...profileEvent, ranks: { ...profileEvent.ranks, wingman: '18' } }],
      ['competitive not an array', { ...profileEvent, ranks: { ...profileEvent.ranks, competitive: 'de_inferno' } }],
      ['competitive rank without a map', { ...profileEvent, ranks: { ...profileEvent.ranks, competitive: [{ rank: 17 }] } }],
      ['skillRatings not an object', { ...profileEvent, skillRatings: 'high' }],
      ['skill rating not a number', { ...profileEvent, skillRatings: { aim: 'high' } }],
    ])('invalid message (%s) → dead-letter', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), stats.upsertProfile);
    });

    it('database error → throws so the message goes to the dead-letter queue', async () => {
      stats.upsertProfile.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(profileEvent)).rejects.toThrow('connection refused');
    });
  });

  describe('MatchesImportedListener', () => {
    const listener = () => new MatchesImportedListener(stats as unknown as StatsService, amqp as unknown as AmqpConnection);

    it('stores the matches and acks', async () => {
      await expect(listener().handle(matchesEvent)).resolves.toBeUndefined();
      expect(stats.addMatches).toHaveBeenCalledWith(STEAM64_ID, [match]);
    });

    it('publishes map_winrate.updated (persistent) with the per-map totals, after the matches are stored', async () => {
      await listener().handle(matchesEvent);

      expect(stats.mapSnapshots).toHaveBeenCalledWith(STEAM64_ID);
      expect(amqp.publish).toHaveBeenCalledWith(
        EXCHANGE,
        Events.MapWinrateUpdated,
        {
          eventId: expect.any(String),
          occurredAt: expect.any(String),
          steam64Id: STEAM64_ID,
          maps: [{ mapName: 'de_inferno', matches: 1, wins: 1, losses: 0, ties: 0 }],
        },
        { persistent: true },
      );
      // Stored first, then counted, then published.
      expect(stats.addMatches.mock.invocationCallOrder[0]).toBeLessThan(stats.mapSnapshots.mock.invocationCallOrder[0]);
      expect(stats.mapSnapshots.mock.invocationCallOrder[0]).toBeLessThan(amqp.publish.mock.invocationCallOrder[0]);
      const published = amqp.publish.mock.calls[0][2];
      expect(Number.isNaN(Date.parse(published.occurredAt))).toBe(false);
      expect(published.eventId).not.toBe(matchesEvent.eventId); // a new event, not a copy
    });

    it('the same matches.imported twice publishes twice, each with its own eventId', async () => {
      await listener().handle(matchesEvent);
      await listener().handle(matchesEvent);
      expect(amqp.publish).toHaveBeenCalledTimes(2);
      expect(amqp.publish.mock.calls[0][2].eventId).not.toBe(amqp.publish.mock.calls[1][2].eventId);
    });

    it('accepts the new optional per-match fields', async () => {
      const detailed = {
        ...match,
        assists: 6,
        headshotKills: 11,
        totalDamage: 2410,
        damagePerRound: 120.5,
        roundsSurvived: 9,
        mvps: 4,
        multi3k: 2,
        multi4k: 1,
        multi5k: 0,
        ctLeetifyRating: null,
        tLeetifyRating: 0.062,
      };
      await expect(listener().handle({ ...matchesEvent, matches: [detailed] })).resolves.toBeUndefined();
      expect(stats.addMatches).toHaveBeenCalledWith(STEAM64_ID, [detailed]);
    });

    it('accepts an empty match list', async () => {
      await expect(listener().handle({ ...matchesEvent, matches: [] })).resolves.toBeUndefined();
    });

    it.each([
      ['steam64Id missing (older publisher)', { ...matchesEvent, steam64Id: undefined }],
      ['steam64Id not digits', { ...matchesEvent, steam64Id: '7656119803420227x' }],
      ['matches not an array', { ...matchesEvent, matches: 'm1' }],
      ['unknown outcome', { ...matchesEvent, matches: [{ ...match, outcome: 'draw' }] }],
      ['map name too long for the column', { ...matchesEvent, matches: [{ ...match, mapName: 'x'.repeat(33) }] }],
      ['kills not a whole number', { ...matchesEvent, matches: [{ ...match, kills: 2.5 }] }],
      ['rating not a number', { ...matchesEvent, matches: [{ ...match, leetifyRating: 'NaN' }] }],
      ['one bad match among good ones', { ...matchesEvent, matches: [match, { ...match, matchId: '' }] }],
      ['assists negative', { ...matchesEvent, matches: [{ ...match, assists: -1 }] }],
      ['damage per round not a number', { ...matchesEvent, matches: [{ ...match, damagePerRound: '120' }] }],
      ['CT rating not a number', { ...matchesEvent, matches: [{ ...match, ctLeetifyRating: 'high' }] }],
      ['more matches than one event may carry', { ...matchesEvent, matches: Array.from({ length: 1001 }, () => match) }],
    ])('invalid message (%s) → dead-letter, nothing stored', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), stats.addMatches);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('database error → throws so the message goes to the dead-letter queue, nothing published', async () => {
      stats.addMatches.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(matchesEvent)).rejects.toThrow('connection refused');
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('publish error → throws so the message goes to the dead-letter queue (not acked)', async () => {
      amqp.publish.mockRejectedValue(new Error('channel closed'));
      await expect(listener().handle(matchesEvent)).rejects.toThrow('channel closed');
    });
  });

  describe('DemoParsedListener', () => {
    const listener = () => new DemoParsedListener(stats as unknown as StatsService);
    const OTHER = '76561198000000009';
    const event = demoParsed(STEAM64_ID, [OTHER]);

    it('hands the event to StatsService and acks; no map_winrate.updated', async () => {
      await expect(listener().handle(event)).resolves.toBeUndefined();
      expect(stats.addDemoMatch).toHaveBeenCalledWith(event);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('acks a duplicate that added nothing', async () => {
      stats.addDemoMatch.mockResolvedValue(0);
      await expect(listener().handle(event)).resolves.toBeUndefined();
    });

    it("never logs a player's Steam64 ID, valid message or not", async () => {
      const lines: string[] = [];
      for (const level of ['log', 'warn'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((m: unknown) => void lines.push(String(m)));
      }
      await listener().handle(event);
      await listener().handle({ ...event, matchKey: 'bad' });
      vi.restoreAllMocks();
      expect(lines).toHaveLength(2);
      expect(lines.join()).not.toMatch(/7656119/);
    });

    it.each([
      ['null', null],
      ['matchKey invalid', { ...event, matchKey: 'abc' }],
      ['no players', { ...event, players: [] }],
    ])('invalid message (%s) → dead-letter', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), stats.addDemoMatch);
    });

    it('database error → throws', async () => {
      stats.addDemoMatch.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(event)).rejects.toThrow('connection refused');
    });
  });

  describe('PlayerLinkedListener', () => {
    const listener = () => new PlayerLinkedListener(stats as unknown as StatsService);
    const event = { eventId: 'evt-4', occurredAt: '2026-12-08T12:00:00.000Z', steam64Id: STEAM64_ID };

    it('registers the player with the time of the event, then acks', async () => {
      await expect(listener().handle(event)).resolves.toBeUndefined();
      expect(stats.registerPlayer).toHaveBeenCalledWith(STEAM64_ID, event.occurredAt);
    });

    it.each([
      ['null', null],
      ['steam64Id invalid', { ...event, steam64Id: '123' }],
      ['occurredAt missing', { ...event, occurredAt: undefined }],
    ])('invalid message (%s) → dead-letter', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), stats.registerPlayer);
    });

    it('database error → throws', async () => {
      stats.registerPlayer.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(event)).rejects.toThrow('connection refused');
    });
  });

  describe('PlayerUnlinkedListener', () => {
    const listener = () => new PlayerUnlinkedListener(stats as unknown as StatsService);
    const event: PlayerUnlinkedEvent = { eventId: 'evt-3', occurredAt: '2026-12-08T12:00:00.000Z', steam64Id: STEAM64_ID };

    it("deletes that player's stats and acks", async () => {
      await expect(listener().handle(event)).resolves.toBeUndefined();
      expect(stats.deletePlayer).toHaveBeenCalledWith(STEAM64_ID, event.occurredAt);
    });

    it.each([
      ['occurredAt missing', { ...event, occurredAt: undefined }],
      ['not an object', 'hello'],
      ['null', null],
      ['steam64Id missing', { ...event, steam64Id: undefined }],
      ['a user id instead of a Steam64 ID', { ...event, steam64Id: USER_ID }],
      ['steam64Id as a number', { ...event, steam64Id: Number(STEAM64_ID) }],
    ])('invalid message (%s) → dead-letter, nothing deleted', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), stats.deletePlayer);
    });

    it('database error → throws so the deletion is retried from the dead-letter queue, not lost', async () => {
      stats.deletePlayer.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(event)).rejects.toThrow('connection refused');
    });
  });
});
