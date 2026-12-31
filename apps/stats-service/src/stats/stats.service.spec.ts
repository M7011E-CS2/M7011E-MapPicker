import type { ImportedMatch, ProfileImportedEvent } from 'contracts';
import type { DataSource, Repository } from 'typeorm';
import { CompetitiveRank } from './competitive-rank.entity.js';
import { demoParsed } from '../../test/demo-parsed.fixture.js';
import { DemoMatch } from './demo-match.entity.js';
import { PlayerMatch } from './player-match.entity.js';
import { PlayerProfile } from './player-profile.entity.js';
import { ProfileSnapshot } from './profile-snapshot.entity.js';
import { StatsService } from './stats.service.js';

/** Unit tests with a mocked database. The SQL itself is tested against a real Postgres in test/app.e2e-spec.ts. */

const STEAM64_ID = '76561198034202275';

const profileEvent: ProfileImportedEvent = {
  eventId: 'evt-1',
  occurredAt: '2026-12-08T12:00:00.000Z',
  userId: 'b6f1c7e2-0000-4000-8000-000000000001', // requester; not stored by stats-service
  steam64Id: STEAM64_ID,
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
  skillRatings: { aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ctLeetify: 0.05, tLeetify: 0.02 },
};
/** In PROFILE_COLUMNS order. */
const PROFILE_VALUES = [0.4333, 3662, 26235, 10, 3555, 2.68, 18, 12000, 92.1, 61.4, 55.2, 0.14, 0.03, 0.05, 0.02];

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
};

type Mock = ReturnType<typeof vi.fn>;

describe('StatsService', () => {
  let dataSource: { query: Mock; transaction: Mock; manager: unknown };
  let manager: { query: Mock; delete: Mock; insert: Mock; findBy: Mock; createQueryBuilder: Mock };
  let insertBuilder: Record<string, Mock>;
  let demoMatches: { find: Mock };
  let profiles: { findOneBy: Mock };
  let matches: { find: Mock };
  let competitiveRanks: { find: Mock };
  let queryBuilder: Record<string, Mock>;
  let snapshots: { createQueryBuilder: Mock };
  let service: StatsService;

  beforeEach(() => {
    insertBuilder = { execute: vi.fn().mockResolvedValue({ raw: [{}, {}] }) };
    for (const step of ['insert', 'into', 'values', 'orIgnore', 'returning']) insertBuilder[step] = vi.fn().mockReturnValue(insertBuilder);
    manager = {
      query: vi.fn(),
      delete: vi.fn().mockResolvedValue({}),
      insert: vi.fn().mockResolvedValue({}),
      findBy: vi.fn().mockResolvedValue([]),
      createQueryBuilder: vi.fn().mockReturnValue(insertBuilder),
    };
    demoMatches = { find: vi.fn().mockResolvedValue([]) };
    dataSource = {
      manager,
      query: vi.fn(),
      // Run the work with the mocked transaction manager, like TypeORM does.
      transaction: vi.fn((work: (m: typeof manager) => Promise<unknown>) => work(manager)),
    };
    profiles = { findOneBy: vi.fn() };
    matches = { find: vi.fn().mockResolvedValue([]) };
    competitiveRanks = { find: vi.fn().mockResolvedValue([]) };
    queryBuilder = { where: vi.fn(), andWhere: vi.fn(), orderBy: vi.fn(), getMany: vi.fn().mockResolvedValue([]) };
    for (const step of ['where', 'andWhere', 'orderBy']) queryBuilder[step].mockReturnValue(queryBuilder);
    snapshots = { createQueryBuilder: vi.fn().mockReturnValue(queryBuilder) };
    service = new StatsService(
      dataSource as unknown as DataSource,
      profiles as unknown as Repository<PlayerProfile>,
      matches as unknown as Repository<PlayerMatch>,
      competitiveRanks as unknown as Repository<CompetitiveRank>,
      snapshots as unknown as Repository<ProfileSnapshot>,
      demoMatches as unknown as Repository<DemoMatch>,
    );
  });

  describe('upsertProfile', () => {
    it('writes the snapshot, the profile and the competitive ranks in one transaction', async () => {
      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ steam64_id: STEAM64_ID }]);

      await expect(service.upsertProfile(profileEvent)).resolves.toBe(true);

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      const [snapshotSql, snapshotParams] = manager.query.mock.calls[0];
      expect(snapshotSql).toContain('INSERT INTO profile_snapshots');
      expect(snapshotSql).toContain('ON CONFLICT (event_id) DO NOTHING');
      expect(snapshotParams).toEqual(['evt-1', STEAM64_ID, profileEvent.occurredAt, ...PROFILE_VALUES]);

      const [profileSql, profileParams] = manager.query.mock.calls[1];
      expect(profileSql).toContain('ON CONFLICT (steam64_id) DO UPDATE');
      expect(profileSql).toContain('WHERE player_profiles.source_occurred_at < EXCLUDED.source_occurred_at');
      expect(profileParams).toEqual([STEAM64_ID, profileEvent.occurredAt, ...PROFILE_VALUES]);

      expect(manager.delete).toHaveBeenCalledWith(CompetitiveRank, { steam64Id: STEAM64_ID });
      expect(manager.insert).toHaveBeenCalledWith(CompetitiveRank, [{ steam64Id: STEAM64_ID, mapName: 'de_inferno', rank: 17 }]);
    });

    it('passes every value as a parameter, never inside the SQL string', async () => {
      manager.query.mockResolvedValue([{ steam64_id: STEAM64_ID }]);
      await service.upsertProfile(profileEvent);
      for (const [sql] of manager.query.mock.calls) {
        expect(sql).not.toContain(STEAM64_ID);
        expect(sql).not.toContain('evt-1');
      }
    });

    it('older event: keeps it in the history but leaves the profile and its ranks alone', async () => {
      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]); // profile WHERE skipped the update

      await expect(service.upsertProfile(profileEvent)).resolves.toBe(false);

      expect(manager.query.mock.calls[0][0]).toContain('INSERT INTO profile_snapshots');
      expect(manager.delete).not.toHaveBeenCalled();
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('stores missing optional fields (older publisher) as null and clears the competitive ranks', async () => {
      manager.query.mockResolvedValue([{ steam64_id: STEAM64_ID }]);
      const oldShape: ProfileImportedEvent = {
        ...profileEvent,
        ranks: { premier: 26235, faceit: 10, faceitElo: 3555, leetify: 2.68 },
        skillRatings: undefined,
      };

      await service.upsertProfile(oldShape);

      const [, params] = manager.query.mock.calls[1];
      expect(params.slice(2)).toEqual([0.4333, 3662, 26235, 10, 3555, 2.68, null, null, null, null, null, null, null, null, null]);
      expect(manager.delete).toHaveBeenCalledWith(CompetitiveRank, { steam64Id: STEAM64_ID });
      expect(manager.insert).not.toHaveBeenCalled();
    });
  });

  describe('addMatches', () => {
    it('inserts all matches in one parameterized statement', async () => {
      await service.addMatches(STEAM64_ID, [match, { ...match, matchId: 'm2', outcome: 'loss' }]);

      expect(dataSource.query).toHaveBeenCalledTimes(1);
      const [sql, params] = dataSource.query.mock.calls[0];
      expect(params).toHaveLength(2 * 22);
      expect(params.slice(0, 22)).toEqual([
        STEAM64_ID, 'm1', '2026-12-01T20:15:00.000Z', 'de_inferno', 'matchmaking', 'win', 13, 7, 24, 15, 0.0712,
        6, 11, 2410, 120.5, 9, 4, 2, 1, 0, 0.081, 0.062,
      ]);
      expect(sql).toContain('($1, $2,');
      expect(sql).toContain('($23, $24,');
      expect(sql).not.toContain(STEAM64_ID);
      expect(sql).not.toContain('de_inferno');
    });

    it('a stored match keeps its values: only empty detail columns are filled in', async () => {
      await service.addMatches(STEAM64_ID, [match]);
      const [sql] = dataSource.query.mock.calls[0];
      expect(sql).toContain('ON CONFLICT (steam64_id, match_id) DO UPDATE SET');
      expect(sql).toContain('assists = COALESCE(player_matches.assists, EXCLUDED.assists)');
      expect(sql).not.toMatch(/outcome\s*=/); // the base columns never change
    });

    it('stores missing detail fields (older publisher) as null', async () => {
      const oldShape: ImportedMatch = { ...match, assists: undefined, headshotKills: undefined, totalDamage: undefined, ctLeetifyRating: undefined };
      await service.addMatches(STEAM64_ID, [oldShape]);
      const [, params] = dataSource.query.mock.calls[0];
      expect(params[11]).toBeNull(); // assists
      expect(params[12]).toBeNull(); // headshot_kills
      expect(params[13]).toBeNull(); // total_damage
      expect(params[20]).toBeNull(); // ct_leetify_rating
    });

    it('stores a match listed twice in one event once (Postgres would reject the statement)', async () => {
      await service.addMatches(STEAM64_ID, [match, match]);
      expect(dataSource.query.mock.calls[0][1]).toHaveLength(22);
    });

    it('does nothing for an empty list', async () => {
      await service.addMatches(STEAM64_ID, []);
      expect(dataSource.query).not.toHaveBeenCalled();
    });
  });

  describe('mapStats', () => {
    it('maps rows to camelCase and computes the ratios from raw counts', async () => {
      const lastPlayed = new Date('2026-12-01T20:15:00.000Z');
      dataSource.query.mockResolvedValue([
        {
          map_name: 'de_inferno',
          matches: 4,
          wins: 3,
          losses: 1,
          ties: 0,
          kills: 80,
          deaths: 60,
          detail_kills: 50,
          headshot_kills: 25,
          total_damage: 4000,
          damage_rounds: 50,
          rounds: 60,
          average_leetify_rating: 0.0342,
          multi3k: 3,
          multi4k: 1,
          multi5k: 0,
          last_played_at: lastPlayed,
        },
      ]);

      await expect(service.mapStats(STEAM64_ID)).resolves.toEqual([
        {
          mapName: 'de_inferno',
          matches: 4,
          wins: 3,
          losses: 1,
          ties: 0,
          winrate: 0.75,
          kills: 80,
          deaths: 60,
          headshotPercentage: 0.5,
          averageDamagePerRound: 80,
          rounds: 60,
          averageLeetifyRating: 0.0342,
          multi3k: 3,
          multi4k: 1,
          multi5k: 0,
          lastPlayedAt: lastPlayed,
        },
      ]);
      expect(dataSource.query.mock.calls[0][1]).toEqual([STEAM64_ID]);
    });

    it('null ratios when no match on the map has detail data (imported before it existed)', async () => {
      dataSource.query.mockResolvedValue([
        {
          map_name: 'de_nuke',
          matches: 1,
          wins: 1,
          losses: 0,
          ties: 0,
          kills: 20,
          deaths: 10,
          detail_kills: null,
          headshot_kills: null,
          total_damage: null,
          damage_rounds: null,
          rounds: 20,
          average_leetify_rating: 0.05,
          multi3k: 0,
          multi4k: 0,
          multi5k: 0,
          last_played_at: new Date(),
        },
      ]);
      const [stats] = await service.mapStats(STEAM64_ID);
      expect(stats.headshotPercentage).toBeNull();
      expect(stats.averageDamagePerRound).toBeNull();
    });

    it('average Leetify Rating: a number even if the driver sends text, null when there are no rounds', async () => {
      const row = (map_name: string, rounds: number, average_leetify_rating: string | null) => ({
        map_name,
        matches: 1,
        wins: 1,
        losses: 0,
        ties: 0,
        kills: 0,
        deaths: 0,
        detail_kills: null,
        headshot_kills: null,
        total_damage: null,
        damage_rounds: null,
        rounds,
        average_leetify_rating,
        multi3k: 0,
        multi4k: 0,
        multi5k: 0,
        last_played_at: new Date(),
      });
      dataSource.query.mockResolvedValue([row('de_inferno', 46, '0.0217'), row('de_nuke', 0, null)]);

      const [inferno, nuke] = await service.mapStats(STEAM64_ID);
      expect(inferno).toMatchObject({ rounds: 46, averageLeetifyRating: 0.0217 });
      expect(nuke).toMatchObject({ rounds: 0, averageLeetifyRating: null });
    });

    it('weights the average by rounds in SQL, and never divides by zero', async () => {
      dataSource.query.mockResolvedValue([]);
      await service.mapStats(STEAM64_ID);
      const sql = dataSource.query.mock.calls[0][0] as string;
      expect(sql).toContain('SUM(leetify_rating * (rounds_won + rounds_lost))');
      expect(sql).toContain('NULLIF(SUM(rounds_won + rounds_lost), 0)');
    });

    it('returns [] when the user has no matches', async () => {
      dataSource.query.mockResolvedValue([]);
      await expect(service.mapStats(STEAM64_ID)).resolves.toEqual([]);
    });
  });

  describe('mapSnapshots', () => {
    it('keeps only the win/loss counts per map, in the same order as mapStats', async () => {
      const row = (map_name: string, matches: number, wins: number, losses: number, ties: number) => ({
        map_name,
        matches,
        wins,
        losses,
        ties,
        kills: 0,
        deaths: 0,
        detail_kills: null,
        headshot_kills: null,
        total_damage: null,
        damage_rounds: null,
        rounds: 0,
        average_leetify_rating: null,
        multi3k: 0,
        multi4k: 0,
        multi5k: 0,
        last_played_at: new Date(),
      });
      dataSource.query.mockResolvedValue([row('de_inferno', 4, 3, 1, 0), row('de_nuke', 2, 0, 1, 1)]);

      await expect(service.mapSnapshots(STEAM64_ID)).resolves.toEqual([
        { mapName: 'de_inferno', matches: 4, wins: 3, losses: 1, ties: 0 },
        { mapName: 'de_nuke', matches: 2, wins: 0, losses: 1, ties: 1 },
      ]);
    });

    it('returns [] when the player has no matches', async () => {
      dataSource.query.mockResolvedValue([]);
      await expect(service.mapSnapshots(STEAM64_ID)).resolves.toEqual([]);
    });
  });

  describe('findProfile', () => {
    it('returns null when nothing is imported, without loading ranks', async () => {
      profiles.findOneBy.mockResolvedValue(null);
      await expect(service.findProfile(STEAM64_ID)).resolves.toBeNull();
      expect(profiles.findOneBy).toHaveBeenCalledWith({ steam64Id: STEAM64_ID });
      expect(competitiveRanks.find).not.toHaveBeenCalled();
    });

    it('returns the profile with its competitive ranks', async () => {
      const profile = { steam64Id: STEAM64_ID } as PlayerProfile;
      const ranks = [{ steam64Id: STEAM64_ID, mapName: 'de_inferno', rank: 17 }];
      profiles.findOneBy.mockResolvedValue(profile);
      competitiveRanks.find.mockResolvedValue(ranks);

      await expect(service.findProfile(STEAM64_ID)).resolves.toEqual({ profile, competitiveRanks: ranks });
      expect(competitiveRanks.find).toHaveBeenCalledWith({ where: { steam64Id: STEAM64_ID }, order: { mapName: 'ASC' } });
    });
  });

  describe('history', () => {
    it("returns the player's snapshots oldest first", async () => {
      await service.history(STEAM64_ID, {});
      expect(queryBuilder.where).toHaveBeenCalledWith('s.steam64_id = :steam64Id', { steam64Id: STEAM64_ID });
      expect(queryBuilder.orderBy).toHaveBeenCalledWith('s.taken_at', 'ASC');
      expect(queryBuilder.andWhere).not.toHaveBeenCalled();
    });

    it('filters on from and to as parameters', async () => {
      const from = new Date('2026-12-01T00:00:00Z');
      const to = new Date('2026-12-08T00:00:00Z');
      await service.history(STEAM64_ID, { from, to });
      expect(queryBuilder.andWhere).toHaveBeenCalledWith('s.taken_at >= :from', { from });
      expect(queryBuilder.andWhere).toHaveBeenCalledWith('s.taken_at <= :to', { to });
    });
  });

  describe('listMatches', () => {
    it('newest first (matchId breaks ties), limited, from the offset', async () => {
      await service.listMatches(STEAM64_ID, { limit: 20, offset: 40 });
      expect(matches.find).toHaveBeenCalledWith({
        where: { steam64Id: STEAM64_ID },
        order: { finishedAt: 'DESC', matchId: 'DESC' },
        skip: 40,
        take: 20,
      });
    });

    it('only one map when asked', async () => {
      await service.listMatches(STEAM64_ID, { map: 'de_nuke', limit: 50, offset: 0 });
      expect(matches.find.mock.calls[0][0].where).toEqual({ steam64Id: STEAM64_ID, mapName: 'de_nuke' });
    });
  });

  describe('addDemoMatch', () => {
    const [REGISTERED, UNLINKED, UNKNOWN] = ['76561198000000001', '76561198000000002', '76561198000000003'];
    const event = demoParsed(STEAM64_ID, [REGISTERED, UNLINKED, UNKNOWN]);
    const rows = () => insertBuilder.values.mock.calls[0][0] as { steam64Id: string; uploadedByPlayer: boolean }[];

    it('stores the uploader and the registered players only, asked for with one query', async () => {
      manager.findBy.mockResolvedValue([
        { steam64Id: REGISTERED, registered: true },
        { steam64Id: UNLINKED, registered: false },
      ]);
      await expect(service.addDemoMatch(event)).resolves.toBe(2);

      expect(manager.findBy).toHaveBeenCalledTimes(1);
      expect(rows().map((r) => [r.steam64Id, r.uploadedByPlayer])).toEqual([
        [STEAM64_ID, true],
        [REGISTERED, false],
      ]);
      expect(rows()[0]).toEqual({
        ...event.players[0],
        demoId: event.demoId,
        uploadedByPlayer: true,
        matchKey: event.matchKey,
        playedAt: new Date(event.playedAt),
        mapName: 'de_nuke',
        dataSource: 'faceit',
      });
      expect(insertBuilder.orIgnore).toHaveBeenCalled();
    });

    it('locks registered_players before reading it', async () => {
      await service.addDemoMatch(event);
      expect(manager.query).toHaveBeenCalledWith('LOCK TABLE registered_players IN SHARE MODE');
      expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(manager.findBy.mock.invocationCallOrder[0]);
    });

    it('an uploader who has unlinked since is not stored again', async () => {
      manager.findBy.mockResolvedValue([{ steam64Id: STEAM64_ID, registered: false }]);
      await expect(service.addDemoMatch(event)).resolves.toBe(0);
      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  it('registerPlayer: newer wins, values as parameters', async () => {
    await service.registerPlayer(STEAM64_ID, '2026-12-08T12:00:00.000Z');
    const [sql, params] = manager.query.mock.calls[0];
    expect(sql).toMatch(/WHERE registered_players\.changed_at < EXCLUDED\.changed_at/);
    expect(params).toEqual([STEAM64_ID, true, '2026-12-08T12:00:00.000Z']);
  });

  it('listDemoMatches: newest first, limited', async () => {
    await service.listDemoMatches(STEAM64_ID, 20);
    expect(demoMatches.find).toHaveBeenCalledWith({ where: { steam64Id: STEAM64_ID }, order: { playedAt: 'DESC' }, take: 20 });
  });

  it('deletePlayer marks the player unregistered and removes all their data in one transaction', async () => {
    await service.deletePlayer(STEAM64_ID, '2026-12-08T12:00:00.000Z');
    expect(manager.query.mock.calls[0][1]).toEqual([STEAM64_ID, false, '2026-12-08T12:00:00.000Z']);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    for (const entity of [DemoMatch, PlayerMatch, ProfileSnapshot, CompetitiveRank, PlayerProfile]) {
      expect(manager.delete).toHaveBeenCalledWith(entity, { steam64Id: STEAM64_ID });
    }
  });
});
