import { NotFoundException } from '@nestjs/common';
import type { AuthUser } from 'auth';
import type { PlayerMatch } from './player-match.entity.js';
import type { PlayerProfile } from './player-profile.entity.js';
import type { ProfileSnapshot } from './profile-snapshot.entity.js';
import { StatsController } from './stats.controller.js';
import type { StatsService } from './stats.service.js';

const STEAM64_ID = '76561198034202275';
const user: AuthUser = { userId: 'b6f1c7e2-0000-4000-8000-000000000001', roles: [], steam64Id: STEAM64_ID };
/** Logged in, but no Steam ID linked yet: the token has no steam64_id claim. */
const unlinkedUser: AuthUser = { ...user, steam64Id: null };

const ratings = {
  ratingAim: 92.1,
  ratingPositioning: 61.4,
  ratingUtility: 55.2,
  ratingClutch: 0.14,
  ratingOpening: 0.03,
  ratingCtLeetify: 0.05,
  ratingTLeetify: 0.02,
};
const ratingsResponse = { aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ctLeetify: 0.05, tLeetify: 0.02 };

type Mock = ReturnType<typeof vi.fn>;

describe('StatsController', () => {
  let stats: { findProfile: Mock; mapStats: Mock; history: Mock; listMatches: Mock };
  let controller: StatsController;

  beforeEach(() => {
    stats = {
      findProfile: vi.fn(),
      mapStats: vi.fn(),
      history: vi.fn().mockResolvedValue([]),
      listMatches: vi.fn().mockResolvedValue([]),
    };
    controller = new StatsController(stats as unknown as StatsService);
  });

  describe('GET /me', () => {
    it("returns the caller's profile, looked up by the token's Steam64 ID", async () => {
      const updatedAt = new Date('2026-12-08T12:00:00.000Z');
      const profile: PlayerProfile = {
        steam64Id: STEAM64_ID,
        winrate: 0.4333,
        totalMatches: 3662,
        rankPremier: 26235,
        rankFaceit: 10,
        rankFaceitElo: 3555,
        rankLeetify: 2.68,
        rankWingman: 18,
        rankRenown: 12000,
        ...ratings,
        sourceOccurredAt: updatedAt,
        updatedAt,
      };
      stats.findProfile.mockResolvedValue({
        profile,
        competitiveRanks: [{ steam64Id: STEAM64_ID, mapName: 'de_inferno', rank: 17 }],
      });

      await expect(controller.getProfile(user)).resolves.toEqual({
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
        skillRatings: ratingsResponse,
        updatedAt,
      });
      expect(stats.findProfile).toHaveBeenCalledWith(STEAM64_ID);
    });

    it('404 when nothing has been imported for the caller', async () => {
      stats.findProfile.mockResolvedValue(null);
      await expect(controller.getProfile(user)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('GET /me/history maps the snapshots and passes the date range', async () => {
    const takenAt = new Date('2026-12-08T12:00:00.000Z');
    const snapshot: ProfileSnapshot = {
      eventId: 'evt-1',
      steam64Id: STEAM64_ID,
      takenAt,
      winrate: 0.5,
      totalMatches: 100,
      rankPremier: 20000,
      rankFaceit: null,
      rankFaceitElo: null,
      rankLeetify: 1.5,
      rankWingman: null,
      rankRenown: null,
      ...ratings,
    };
    stats.history.mockResolvedValue([snapshot]);
    const from = new Date('2026-12-01T00:00:00.000Z');

    await expect(controller.getHistory(user, { from })).resolves.toEqual([
      {
        takenAt,
        winrate: 0.5,
        totalMatches: 100,
        ranks: { premier: 20000, faceit: null, faceitElo: null, leetify: 1.5, wingman: null, renown: null },
        skillRatings: ratingsResponse,
      },
    ]);
    expect(stats.history).toHaveBeenCalledWith(STEAM64_ID, { from, to: undefined });
  });

  it("GET /me/maps returns the caller's per-map stats", async () => {
    stats.mapStats.mockResolvedValue([]);
    await expect(controller.getMaps(user)).resolves.toEqual([]);
    expect(stats.mapStats).toHaveBeenCalledWith(STEAM64_ID);
  });

  describe('GET /me/matches', () => {
    it("returns the caller's matches without the Steam64 ID", async () => {
      const match = {
        steam64Id: STEAM64_ID,
        matchId: 'm1',
        finishedAt: new Date('2026-12-01T20:15:00.000Z'),
        mapName: 'de_inferno',
        dataSource: 'matchmaking',
        outcome: 'win',
        roundsWon: 13,
        roundsLost: 7,
        kills: 24,
        deaths: 15,
        leetifyRating: 0.0712,
        assists: 6,
        headshotKills: 11,
        totalDamage: 2410,
        damagePerRound: 120.5,
        roundsSurvived: 9,
        mvps: 4,
        multi3k: 2,
        multi4k: 1,
        multi5k: 0,
        ctLeetifyRating: 0.081,
        tLeetifyRating: 0.062,
      } satisfies PlayerMatch;
      stats.listMatches.mockResolvedValue([match]);

      const [result] = await controller.getMatches(user, { map: 'de_inferno', limit: 10 });

      const { steam64Id, ...expected } = match;
      void steam64Id;
      expect(result).toEqual(expected);
      expect(stats.listMatches).toHaveBeenCalledWith(STEAM64_ID, { map: 'de_inferno', limit: 10 });
    });

    it('defaults to 50 matches', async () => {
      await controller.getMatches(user, {} as never);
      expect(stats.listMatches).toHaveBeenCalledWith(STEAM64_ID, { map: undefined, limit: 50 });
    });
  });

  describe('no Steam ID linked (token without steam64_id) → 404, the database is never asked', () => {
    it.each([
      ['GET /me', () => controller.getProfile(unlinkedUser)],
      ['GET /me/history', () => controller.getHistory(unlinkedUser, {})],
      ['GET /me/maps', () => controller.getMaps(unlinkedUser)],
      ['GET /me/matches', () => controller.getMatches(unlinkedUser, { limit: 10 })],
    ])('%s', async (_, call) => {
      const result = call();
      await expect(result).rejects.toBeInstanceOf(NotFoundException);
      await expect(result).rejects.toThrow('No Steam ID linked');
      for (const method of Object.values(stats)) expect(method).not.toHaveBeenCalled();
    });
  });
});
