import { AmqpConnection, Nack } from '@golevelup/nestjs-rabbitmq';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { JWT_KEY_SET } from 'auth';
import { EXCHANGE, Events, type ImportedMatch, type MatchesImportedEvent, type ProfileImportedEvent } from 'contracts';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { MatchesImportedListener } from './../src/events/matches-imported.listener.js';
import { DemoParsedListener } from './../src/events/demo-parsed.listener.js';
import { PlayerLinkedListener } from './../src/events/player-linked.listener.js';
import { ProfileImportedListener } from './../src/events/profile-imported.listener.js';
import { PlayerUnlinkedListener } from './../src/events/player-unlinked.listener.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';
import { demoParsed } from './demo-parsed.fixture.js';

/**
 * Integration test: the whole app against a REAL Postgres 17 (Testcontainers, needs Docker).
 * Migrations, upserts and the per-map GROUP BY run exactly as in production.
 * Fakes: RabbitMQ (listeners are called directly) and Keycloak (tokens signed with a test key).
 * Tokens carry only `sub`: the player is always the Steam64 ID in the URL, never a token claim.
 */

const ISSUER = 'https://keycloak.test/realms/mappick';
/** Players are Steam64 IDs: stats-service stores no Keycloak user ids. */
const ALICE = '76561198000000001';
const BOB = '76561198000000002';
/** A Keycloak `sub`. Only the token carries it; nothing is stored under it. */
const SOME_USER = 'b6f1c7e2-0000-4000-8000-000000000001';

/** Replaces MessagingModule: nothing subscribes to real queues. */
@Global()
@Module({
  providers: [{ provide: AmqpConnection, useValue: { publish: vi.fn() } }],
  exports: [AmqpConnection],
})
class FakeMessagingModule {}

function profileEvent(
  steam64Id: string,
  occurredAt: string,
  winrate: number,
  competitive = [{ mapName: 'de_inferno', rank: 17 }],
): ProfileImportedEvent {
  return {
    eventId: `${steam64Id}@${Date.parse(occurredAt)}`, // unique per player and time, ≤ 64 chars
    occurredAt,
    userId: SOME_USER,
    steam64Id,
    winrate,
    totalMatches: 3662,
    ranks: { premier: 26235, faceit: null, faceitElo: null, leetify: 2.68, wingman: 18, renown: null, competitive },
    skillRatings: { aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ctLeetify: 0.05, tLeetify: 0.02 },
  };
}

function match(matchId: string, mapName: string, outcome: ImportedMatch['outcome'], finishedAt = '2026-12-01T20:00:00.000Z'): ImportedMatch {
  return {
    matchId,
    finishedAt,
    mapName,
    dataSource: 'matchmaking',
    outcome,
    roundsWon: 13,
    roundsLost: 7,
    kills: 20,
    deaths: 10,
    leetifyRating: 0.0712,
    assists: 5,
    headshotKills: 10,
    totalDamage: 1600, // 80 damage per round over 20 rounds
    damagePerRound: 80,
    roundsSurvived: 8,
    mvps: 3,
    multi3k: 1,
    multi4k: 0,
    multi5k: 0,
    ctLeetifyRating: 0.081,
    tLeetifyRating: 0.062,
  };
}

/** The shape leetify-service published before the detail fields existed. */
function oldMatch(matchId: string, mapName: string): ImportedMatch {
  const base = match(matchId, mapName, 'win');
  return {
    matchId,
    mapName,
    finishedAt: base.finishedAt,
    dataSource: base.dataSource,
    outcome: base.outcome,
    roundsWon: base.roundsWon,
    roundsLost: base.roundsLost,
    kills: base.kills,
    deaths: base.deaths,
    leetifyRating: base.leetifyRating,
  };
}

function matchesEvent(steam64Id: string, matches: ImportedMatch[]): MatchesImportedEvent {
  return { eventId: `matches-${steam64Id}`, occurredAt: '2026-12-08T12:00:00.000Z', userId: SOME_USER, steam64Id, matches };
}

describe('stats-service (e2e, real Postgres)', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<App>;
  let privateKey: CryptoKey;
  let profiles: ProfileImportedListener;
  let matches: MatchesImportedListener;
  let unlinks: PlayerUnlinkedListener;

  /** A valid token for some logged-in user. No steam64_id claim: stats-service does not need one. */
  const token = () =>
    new SignJWT({ sub: SOME_USER })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:17').start();
    process.env.DATABASE_URL = postgres.getConnectionUri();
    process.env.KEYCLOAK_ISSUER = ISSUER;

    // Act as Keycloak: the app only gets the public key.
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' };

    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideModule(MessagingModule)
      .useModule(FakeMessagingModule)
      .overrideProvider(JWT_KEY_SET)
      .useValue(createLocalJWKSet({ keys: [jwk] }))
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init(); // runs the migration against the container

    profiles = app.get(ProfileImportedListener);
    matches = app.get(MatchesImportedListener);
    unlinks = app.get(PlayerUnlinkedListener);
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
  });

  beforeEach(async () => {
    await app.get(DataSource).query('TRUNCATE demo_matches, registered_players, player_matches, profile_snapshots, player_competitive_ranks, player_profiles');
  });

  describe('public routes', () => {
    it('GET /health → 200 without a token, database up', () =>
      request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok', database: 'up' }));

    it('GET /docs-json → the OpenAPI spec lists the stats routes', async () => {
      const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
      expect(Object.keys(res.body.paths)).toEqual(
        expect.arrayContaining([
          '/players/{steam64Id}',
          '/players/{steam64Id}/history',
          '/players/{steam64Id}/maps',
          '/players/{steam64Id}/matches',
          '/players/{steam64Id}/demos',
          '/health',
        ]),
      );
      // The path parameter is documented once, with 400/401 responses.
      const getMaps = res.body.paths['/players/{steam64Id}/maps'].get;
      expect(getMaps.parameters.filter((p: { name: string }) => p.name === 'steam64Id')).toHaveLength(1);
      expect(Object.keys(getMaps.responses)).toEqual(expect.arrayContaining(['200', '400', '401']));
      expect(Object.keys(res.body.paths['/players/{steam64Id}'].get.responses)).toContain('404');
    });
  });

  describe('auth (failure tests)', () => {
    it.each(['', '/history', '/maps', '/matches', '/demos'])('GET /players/:steam64Id%s → 401 without a token', (suffix) =>
      request(app.getHttpServer()).get(`/players/${ALICE}${suffix}`).expect(401),
    );

    it('GET /players/:steam64Id/maps → 401 with a token that is not from our Keycloak', async () => {
      const foreignKey = (await generateKeyPair('RS256')).privateKey;
      const forged = await new SignJWT({ sub: SOME_USER })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer(ISSUER)
        .setExpirationTime('5m')
        .sign(foreignKey);
      await request(app.getHttpServer()).get(`/players/${ALICE}/maps`).set('Authorization', `Bearer ${forged}`).expect(401);
    });

    it('401 comes before 400: an invalid Steam64 ID without a token is still 401', () =>
      request(app.getHttpServer()).get('/players/not-a-steam-id').expect(401));
  });

  describe('invalid steam64Id (failure tests)', () => {
    it.each([
      ['wrong length (16 digits)', '7656119800000000'],
      ['wrong length (18 digits)', '765611980000000010'],
      ['non-digits', '7656119800000000x'],
      ['wrong prefix', '12345678901234567'],
    ])('400 for %s on every route', async (_, steam64Id) => {
      const auth = `Bearer ${await token()}`;
      for (const suffix of ['', '/history', '/maps', '/matches', '/demos']) {
        const res = await request(app.getHttpServer()).get(`/players/${steam64Id}${suffix}`).set('Authorization', auth).expect(400);
        expect(res.body.message).toEqual([expect.stringContaining('steam64Id')]);
      }
    });
  });

  describe('invalid events (failure tests)', () => {
    it('profile.imported without steam64Id → Nack(false) (dead-letter), nothing stored', async () => {
      const { steam64Id, ...withoutSteamId } = profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5);
      void steam64Id;
      const result = await profiles.handle(withoutSteamId);
      expect(result).toBeInstanceOf(Nack);
      expect((result as Nack).requeue).toBe(false);
      expect(await app.get(DataSource).query('SELECT 1 FROM player_profiles')).toEqual([]);
    });

    it('matches.imported with a malformed steam64Id → Nack(false), nothing stored', async () => {
      const result = await matches.handle({ ...matchesEvent(ALICE, [match('m1', 'de_inferno', 'win')]), steam64Id: '123' });
      expect(result).toBeInstanceOf(Nack);
      expect(await app.get(DataSource).query('SELECT 1 FROM player_matches')).toEqual([]);
    });
  });

  describe('GET /players/:steam64Id', () => {
    it('404 for an unknown player (nothing imported)', async () => {
      await request(app.getHttpServer())
        .get(`/players/${ALICE}`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(404);
    });

    it('200 with the imported profile', async () => {
      await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.4333));

      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(200);
      expect(res.body).toEqual({
        winrate: 0.4333,
        totalMatches: 3662,
        ranks: {
          premier: 26235,
          faceit: null,
          faceitElo: null,
          leetify: 2.68,
          wingman: 18,
          renown: null,
          competitive: [{ mapName: 'de_inferno', rank: 17 }],
        },
        skillRatings: { aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ctLeetify: 0.05, tLeetify: 0.02 },
        updatedAt: expect.any(String),
      });
    });

    it('a newer profile replaces the per-map competitive ranks, an older one does not', async () => {
      await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5, [{ mapName: 'de_inferno', rank: 17 }]));
      await profiles.handle(
        profileEvent(ALICE, '2026-12-08T13:00:00.000Z', 0.5, [
          { mapName: 'de_nuke', rank: 15 },
          { mapName: 'de_ancient', rank: 12 },
        ]),
      );
      await profiles.handle(profileEvent(ALICE, '2026-12-08T11:00:00.000Z', 0.5, [{ mapName: 'de_dust2', rank: 1 }]));

      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}`)
        .set('Authorization', `Bearer ${await token()}`);
      expect(res.body.ranks.competitive).toEqual([
        { mapName: 'de_ancient', rank: 12 },
        { mapName: 'de_nuke', rank: 15 },
      ]);
    });

    it('a newer event overwrites, an older (out-of-order) event does not', async () => {
      await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5));
      await profiles.handle(profileEvent(ALICE, '2026-12-08T13:00:00.000Z', 0.6)); // newer → wins
      await profiles.handle(profileEvent(ALICE, '2026-12-08T11:00:00.000Z', 0.1)); // older → ignored

      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}`)
        .set('Authorization', `Bearer ${await token()}`);
      expect(res.body.winrate).toBe(0.6);
    });
  });

  describe('GET /players/:steam64Id/history', () => {
    it('one entry per import, oldest first, including out-of-order and without duplicates', async () => {
      const at12 = profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5);
      await profiles.handle(at12);
      await profiles.handle(profileEvent(ALICE, '2026-12-08T13:00:00.000Z', 0.6));
      await profiles.handle(profileEvent(ALICE, '2026-12-08T11:00:00.000Z', 0.4)); // late, still history
      await profiles.handle(at12); // duplicate delivery

      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/history`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(200);
      expect(res.body.map((s: { winrate: number }) => s.winrate)).toEqual([0.4, 0.5, 0.6]);
      expect(res.body[0]).toEqual({
        takenAt: '2026-12-08T11:00:00.000Z',
        winrate: 0.4,
        totalMatches: 3662,
        ranks: { premier: 26235, faceit: null, faceitElo: null, leetify: 2.68, wingman: 18, renown: null },
        skillRatings: { aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ctLeetify: 0.05, tLeetify: 0.02 },
      });
    });

    it('filters on from/to', async () => {
      await profiles.handle(profileEvent(ALICE, '2026-12-01T12:00:00.000Z', 0.4));
      await profiles.handle(profileEvent(ALICE, '2026-12-05T12:00:00.000Z', 0.5));
      await profiles.handle(profileEvent(ALICE, '2026-12-09T12:00:00.000Z', 0.6));

      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/history?from=2026-12-02T00:00:00Z&to=2026-12-08T00:00:00Z`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(200);
      expect(res.body.map((s: { winrate: number }) => s.winrate)).toEqual([0.5]);
    });

    it('400 when from is not a date', async () => {
      await request(app.getHttpServer())
        .get(`/players/${ALICE}/history?from=yesterday`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(400);
    });
  });

  describe('GET /players/:steam64Id/matches', () => {
    it("newest first, with Leetify's per-match values, optionally one map", async () => {
      await matches.handle(
        matchesEvent(ALICE, [
          match('m1', 'de_inferno', 'win', '2026-12-01T20:00:00.000Z'),
          match('m2', 'de_nuke', 'loss', '2026-12-03T20:00:00.000Z'),
          match('m3', 'de_inferno', 'loss', '2026-12-02T20:00:00.000Z'),
        ]),
      );
      const auth = `Bearer ${await token()}`;

      const all = await request(app.getHttpServer()).get(`/players/${ALICE}/matches`).set('Authorization', auth).expect(200);
      expect(all.body.map((m: { matchId: string }) => m.matchId)).toEqual(['m2', 'm3', 'm1']);
      expect(all.body[0]).toEqual({
        matchId: 'm2',
        finishedAt: '2026-12-03T20:00:00.000Z',
        mapName: 'de_nuke',
        dataSource: 'matchmaking',
        outcome: 'loss',
        roundsWon: 13,
        roundsLost: 7,
        kills: 20,
        deaths: 10,
        leetifyRating: 0.0712,
        ctLeetifyRating: 0.081,
        tLeetifyRating: 0.062,
        assists: 5,
        headshotKills: 10,
        totalDamage: 1600,
        damagePerRound: 80,
        roundsSurvived: 8,
        mvps: 3,
        multi3k: 1,
        multi4k: 0,
        multi5k: 0,
      });

      const inferno = await request(app.getHttpServer())
        .get(`/players/${ALICE}/matches?map=de_inferno&limit=1`)
        .set('Authorization', auth)
        .expect(200);
      expect(inferno.body.map((m: { matchId: string }) => m.matchId)).toEqual(['m3']);
    });

    it('two pages together hold every match exactly once, also with equal finishedAt', async () => {
      const sameTime = '2026-12-05T20:00:00.000Z';
      await matches.handle(
        matchesEvent(ALICE, [
          match('m1', 'de_inferno', 'win', '2026-12-01T20:00:00.000Z'),
          match('m2', 'de_nuke', 'loss', sameTime),
          match('m3', 'de_mirage', 'win', sameTime), // same time as m2: only matchId orders them
          match('m4', 'de_inferno', 'tie', '2026-12-04T20:00:00.000Z'),
          match('m5', 'de_dust2', 'loss', '2026-12-06T20:00:00.000Z'),
        ]),
      );
      const auth = `Bearer ${await token()}`;
      const page = async (offset: number) =>
        (await request(app.getHttpServer())
          .get(`/players/${ALICE}/matches?limit=2&offset=${offset}`)
          .set('Authorization', auth)
          .expect(200)).body.map((m: { matchId: string }) => m.matchId) as string[];

      const first = await page(0);
      const second = await page(2);
      const third = await page(4);
      expect(first).toEqual(['m5', 'm3']); // m3 before m2: same time, matchId descending
      expect(second).toEqual(['m2', 'm4']);
      expect(third).toEqual(['m1']);
      expect([...first, ...second, ...third].sort()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
      expect(await page(5)).toEqual([]); // past the end: empty, not an error
    });

    it.each(['limit=0', 'limit=201', 'limit=ten', 'offset=-1', 'offset=1.5', 'offset=100001', 'unknown=1'])(
      '400 on invalid query (%s)',
      async (query) => {
        await request(app.getHttpServer())
          .get(`/players/${ALICE}/matches?${query}`)
          .set('Authorization', `Bearer ${await token()}`)
          .expect(400);
      },
    );
  });

  describe('GET /players/:steam64Id/maps', () => {
    it('groups the matches per map, most played first', async () => {
      await matches.handle(
        matchesEvent(ALICE, [
          match('m1', 'de_inferno', 'win', '2026-12-01T20:00:00.000Z'),
          match('m2', 'de_inferno', 'loss', '2026-12-03T20:00:00.000Z'),
          match('m3', 'de_inferno', 'win', '2026-12-02T20:00:00.000Z'),
          match('m4', 'de_mirage', 'tie'),
        ]),
      );

      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/maps`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(200);
      expect(res.body).toEqual([
        {
          mapName: 'de_inferno',
          matches: 3,
          wins: 2,
          losses: 1,
          ties: 0,
          winrate: 2 / 3,
          kills: 60,
          deaths: 30,
          headshotPercentage: 0.5, // 30 headshot kills / 60 kills
          averageDamagePerRound: 80, // 4800 damage / 60 rounds
          rounds: 60,
          averageLeetifyRating: 0.0712, // every match has the same rating
          multi3k: 3,
          multi4k: 0,
          multi5k: 0,
          lastPlayedAt: '2026-12-03T20:00:00.000Z',
        },
        expect.objectContaining({ mapName: 'de_mirage', matches: 1, wins: 0, ties: 1, winrate: 0 }),
      ]);
    });

    it('the same event twice does not count any match twice (idempotent)', async () => {
      const event = matchesEvent(ALICE, [match('m1', 'de_nuke', 'win'), match('m2', 'de_nuke', 'loss')]);
      await matches.handle(event);
      await matches.handle(event);
      await matches.handle(matchesEvent(ALICE, [match('m2', 'de_nuke', 'loss'), match('m3', 'de_nuke', 'win')]));

      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/maps`)
        .set('Authorization', `Bearer ${await token()}`);
      expect(res.body).toEqual([expect.objectContaining({ mapName: 'de_nuke', matches: 3, wins: 2, losses: 1 })]);
    });

    it('a re-import fills in the details of matches stored before they existed', async () => {
      await matches.handle(matchesEvent(ALICE, [oldMatch('m1', 'de_mirage')]));
      const auth = `Bearer ${await token()}`;

      let res = await request(app.getHttpServer()).get(`/players/${ALICE}/maps`).set('Authorization', auth);
      expect(res.body[0]).toMatchObject({ headshotPercentage: null, averageDamagePerRound: null, multi3k: 0 });

      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_mirage', 'win')]));
      res = await request(app.getHttpServer()).get(`/players/${ALICE}/maps`).set('Authorization', auth);
      expect(res.body[0]).toMatchObject({ matches: 1, headshotPercentage: 0.5, averageDamagePerRound: 80, multi3k: 1 });

      // An old-shape event never blanks the details out again.
      await matches.handle(matchesEvent(ALICE, [oldMatch('m1', 'de_mirage')]));
      res = await request(app.getHttpServer()).get(`/players/${ALICE}/maps`).set('Authorization', auth);
      expect(res.body[0]).toMatchObject({ headshotPercentage: 0.5 });
    });

    it('ratios only count matches that have the details', async () => {
      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_vertigo', 'win'), oldMatch('m2', 'de_vertigo')]));
      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/maps`)
        .set('Authorization', `Bearer ${await token()}`);
      // m2 has no headshot or damage data, so only m1's 20 kills / 20 rounds count.
      expect(res.body[0]).toMatchObject({ matches: 2, kills: 40, headshotPercentage: 0.5, averageDamagePerRound: 80 });
    });

    it('averages the Leetify Rating weighted by rounds, not per match', async () => {
      await matches.handle(
        matchesEvent(ALICE, [
          { ...match('m1', 'de_dust2', 'win'), roundsWon: 13, roundsLost: 3, leetifyRating: 0.1 }, // 16 rounds
          { ...match('m2', 'de_dust2', 'loss'), roundsWon: 14, roundsLost: 16, leetifyRating: -0.02 }, // 30 rounds
        ]),
      );
      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/maps`)
        .set('Authorization', `Bearer ${await token()}`);
      // (0.1 × 16 + -0.02 × 30) / 46 = 1 / 46 ≈ 0.0217. The plain average would be 0.04.
      expect(res.body[0]).toMatchObject({ mapName: 'de_dust2', rounds: 46 });
      expect(typeof res.body[0].averageLeetifyRating).toBe('number');
      expect(res.body[0].averageLeetifyRating).toBeCloseTo(1 / 46, 6);
    });

    it('average Leetify Rating is null when the matches have no rounds', async () => {
      await matches.handle(
        matchesEvent(ALICE, [{ ...match('m1', 'de_train', 'tie'), roundsWon: 0, roundsLost: 0 }]),
      );
      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/maps`)
        .set('Authorization', `Bearer ${await token()}`);
      expect(res.body[0]).toMatchObject({ mapName: 'de_train', rounds: 0, averageLeetifyRating: null });
    });

    it("only returns the requested player's matches", async () => {
      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_inferno', 'win')]));
      await matches.handle(matchesEvent(BOB, [match('m1', 'de_ancient', 'loss')])); // same match, other player

      const res = await request(app.getHttpServer())
        .get(`/players/${BOB}/maps`)
        .set('Authorization', `Bearer ${await token()}`);
      expect(res.body).toEqual([expect.objectContaining({ mapName: 'de_ancient', matches: 1, losses: 1 })]);
    });

    it('[] when nothing has been imported', async () => {
      const res = await request(app.getHttpServer())
        .get(`/players/${ALICE}/maps`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(200);
      expect(res.body).toEqual([]);
    });
  });

  describe('map_winrate.updated (published after matches.imported)', () => {
    it("carries the player's full per-map totals from the real database, most played first", async () => {
      const amqp = app.get(AmqpConnection);
      const publish = amqp.publish as ReturnType<typeof vi.fn>;
      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_inferno', 'win'), match('m2', 'de_nuke', 'tie')]));
      publish.mockClear();

      // A second import: one duplicate (m2) and one new match. The event has the totals, not the delta.
      const second = matchesEvent(ALICE, [match('m2', 'de_nuke', 'tie'), match('m3', 'de_inferno', 'loss')]);
      await matches.handle({ ...second, eventId: 'matches-2' });

      expect(publish).toHaveBeenCalledTimes(1);
      const [exchange, routingKey, payload, options] = publish.mock.calls[0];
      expect([exchange, routingKey, options]).toEqual([EXCHANGE, Events.MapWinrateUpdated, { persistent: true }]);
      expect(payload).toEqual({
        eventId: expect.any(String),
        occurredAt: expect.any(String),
        steam64Id: ALICE,
        maps: [
          { mapName: 'de_inferno', matches: 2, wins: 1, losses: 1, ties: 0 },
          { mapName: 'de_nuke', matches: 1, wins: 0, losses: 0, ties: 1 },
        ],
      });
    });

    it('nothing is published for an invalid matches.imported', async () => {
      const publish = app.get(AmqpConnection).publish as ReturnType<typeof vi.fn>;
      publish.mockClear();
      await matches.handle({ ...matchesEvent(ALICE, [match('m1', 'de_inferno', 'win')]), steam64Id: '123' });
      expect(publish).not.toHaveBeenCalled();
    });
  });

  describe("any logged-in user can read any player (intended: squads need teammates' stats)", () => {
    it("a user reads ANOTHER player's profile, history, maps and matches", async () => {
      await profiles.handle(profileEvent(BOB, '2026-12-08T12:00:00.000Z', 0.55));
      await matches.handle(matchesEvent(BOB, [match('m1', 'de_ancient', 'win')]));

      // A token for a different user, with no Steam ID claim at all: only authentication matters.
      const otherUser = await new SignJWT({ sub: 'b6f1c7e2-0000-4000-8000-0000000000ff' })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer(ISSUER)
        .setExpirationTime('5m')
        .sign(privateKey);
      const auth = `Bearer ${otherUser}`;

      const profile = await request(app.getHttpServer()).get(`/players/${BOB}`).set('Authorization', auth).expect(200);
      expect(profile.body.winrate).toBe(0.55);
      const history = await request(app.getHttpServer()).get(`/players/${BOB}/history`).set('Authorization', auth).expect(200);
      expect(history.body).toHaveLength(1);
      const maps = await request(app.getHttpServer()).get(`/players/${BOB}/maps`).set('Authorization', auth).expect(200);
      expect(maps.body).toEqual([expect.objectContaining({ mapName: 'de_ancient', wins: 1 })]);
      const list = await request(app.getHttpServer()).get(`/players/${BOB}/matches`).set('Authorization', auth).expect(200);
      expect(list.body.map((m: { matchId: string }) => m.matchId)).toEqual(['m1']);
    });

    it.each(['/history', '/maps', '/matches', '/demos'])('unknown player on %s → 200 []', async (suffix) => {
      await request(app.getHttpServer())
        .get(`/players/${ALICE}${suffix}`)
        .set('Authorization', `Bearer ${await token()}`)
        .expect(200)
        .expect([]);
    });
  });

  it("player.unlinked removes that player's profile, history, ranks and matches, and nobody else's", async () => {
    await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5));
    await matches.handle(matchesEvent(ALICE, [match('m1', 'de_inferno', 'win')]));
    await profiles.handle(profileEvent(BOB, '2026-12-08T12:00:00.000Z', 0.5));
    await matches.handle(matchesEvent(BOB, [match('m1', 'de_inferno', 'loss')]));

    await unlinks.handle({ eventId: 'unlink-1', occurredAt: '2026-12-08T14:00:00.000Z', steam64Id: ALICE });

    const auth = `Bearer ${await token()}`;
    await request(app.getHttpServer()).get(`/players/${ALICE}`).set('Authorization', auth).expect(404);
    await request(app.getHttpServer()).get(`/players/${ALICE}/maps`).set('Authorization', auth).expect(200).expect([]);
    await request(app.getHttpServer()).get(`/players/${ALICE}/history`).set('Authorization', auth).expect(200).expect([]);
    await request(app.getHttpServer()).get(`/players/${ALICE}/matches`).set('Authorization', auth).expect(200).expect([]);
    const db = app.get(DataSource);
    expect(await db.query('SELECT 1 FROM player_competitive_ranks WHERE steam64_id = $1', [ALICE])).toEqual([]);
    await request(app.getHttpServer()).get(`/players/${BOB}`).set('Authorization', auth).expect(200);
    const bobMaps = await request(app.getHttpServer()).get(`/players/${BOB}/maps`).set('Authorization', auth).expect(200);
    expect(bobMaps.body).toEqual([expect.objectContaining({ mapName: 'de_inferno', matches: 1 })]);
  });

  describe('demo matches', () => {
    const OTHER_DEMO = '1c6f4d2b-8e30-4d9f-8b72-4a5e3c2d1f0b';
    const at = (time: string) => `2026-12-21T${time}:00.000Z`;
    const link = (steam64Id: string, time: string) =>
      app.get(PlayerLinkedListener).handle({ eventId: 'link', occurredAt: at(time), steam64Id });
    const unlink = (steam64Id: string, time: string) => unlinks.handle({ eventId: 'unlink', occurredAt: at(time), steam64Id });
    const parsed = (...args: Parameters<typeof demoParsed>) => app.get(DemoParsedListener).handle(demoParsed(...args));
    const CAROL = '76561198000000003';
    const demosOf = async (steam64Id: string, query = '') =>
      (
        await request(app.getHttpServer())
          .get(`/players/${steam64Id}/demos${query}`)
          .set('Authorization', `Bearer ${await token()}`)
          .expect(200)
      ).body as { demoId: string; uploadedByPlayer: boolean; mapName: string }[];
    const storedPlayers = async () =>
      ((await app.get(DataSource).query('SELECT steam64_id FROM demo_matches ORDER BY steam64_id')) as { steam64_id: string }[]).map((r) => r.steam64_id);

    it('stores the uploader and the linked player, and nobody else', async () => {
      await link(BOB, '09:00');
      await parsed(ALICE, [BOB, CAROL]);

      expect(await storedPlayers()).toEqual([ALICE, BOB]);
      const event = demoParsed(ALICE);
      const { steam64Id, ...stats } = event.players[0];
      void steam64Id;
      const expected = { ...stats, demoId: event.demoId, playedAt: event.playedAt, mapName: 'de_nuke', dataSource: 'faceit' };
      expect(await demosOf(ALICE)).toEqual([{ ...expected, uploadedByPlayer: true }]);
      expect(await demosOf(BOB)).toEqual([{ ...expected, uploadedByPlayer: false }]);
      expect(await demosOf(CAROL)).toEqual([]);
    });

    it('the same event twice, and the same match from a second upload, add nothing', async () => {
      await link(BOB, '09:00');
      await parsed(ALICE, [BOB]);
      await parsed(ALICE, [BOB]);
      await parsed(BOB, [ALICE], { demoId: OTHER_DEMO });
      expect(await storedPlayers()).toEqual([ALICE, BOB]);
      expect((await demosOf(BOB))[0].uploadedByPlayer).toBe(false);
    });

    it('a second upload still adds the match for a player who linked in between', async () => {
      await parsed(ALICE, [BOB]);
      await link(BOB, '11:00');
      await parsed(ALICE, [BOB], { demoId: OTHER_DEMO });
      expect(await demosOf(ALICE)).toHaveLength(1);
      expect((await demosOf(BOB)).map((m) => m.demoId)).toEqual([OTHER_DEMO]);
    });

    it("unlink deletes only that player's rows and stops storing them, as teammate and as uploader", async () => {
      await link(BOB, '09:00');
      await parsed(ALICE, [BOB]);
      await unlink(BOB, '10:00');
      expect(await storedPlayers()).toEqual([ALICE]);

      await parsed(ALICE, [BOB], { demoId: OTHER_DEMO, matchKey: 'b'.repeat(64) });
      await parsed(BOB, [], { demoId: '2d7a5e3c-9f41-4ea0-9c83-5b6f4d3e2a1c', matchKey: 'c'.repeat(64) });
      expect(await storedPlayers()).toEqual([ALICE, ALICE]);
    });

    it('a late player.linked older than the player.unlinked is ignored; a newer one registers again', async () => {
      await unlink(BOB, '10:00');
      await link(BOB, '09:00');
      await parsed(ALICE, [BOB]);
      expect(await demosOf(BOB)).toEqual([]);

      await link(BOB, '11:00');
      await parsed(ALICE, [BOB], { demoId: OTHER_DEMO });
      expect(await demosOf(BOB)).toHaveLength(1);
    });

    it('an unlink at the same moment as the insert never leaves a row behind', async () => {
      for (let i = 0; i < 10; i++) {
        const matchKey = String(i).repeat(64);
        await Promise.all([parsed(ALICE, [], { matchKey }), unlink(ALICE, '10:00')]);
        expect(await storedPlayers()).toEqual([]);
        await app.get(DataSource).query('TRUNCATE registered_players');
      }
    });

    it("demo matches don't change the per-map totals or the match list", async () => {
      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_nuke', 'win')]));
      const auth = `Bearer ${await token()}`;
      const read = async (path: string) => (await request(app.getHttpServer()).get(`/players/${ALICE}${path}`).set('Authorization', auth)).body as unknown;
      const before = [await read('/maps'), await read('/matches')];
      await parsed(ALICE);
      expect([await read('/maps'), await read('/matches')]).toEqual(before);
    });

    it('newest first, with limit; 400 on an invalid limit', async () => {
      await parsed(ALICE, [], { playedAt: '2026-12-01T10:00:00.000Z', mapName: 'de_ancient' });
      await parsed(ALICE, [], { demoId: OTHER_DEMO, matchKey: 'b'.repeat(64), playedAt: '2026-12-02T10:00:00.000Z' });
      expect((await demosOf(ALICE)).map((m) => m.mapName)).toEqual(['de_nuke', 'de_ancient']);
      expect((await demosOf(ALICE, '?limit=1')).map((m) => m.mapName)).toEqual(['de_nuke']);
      const auth = `Bearer ${await token()}`;
      for (const query of ['limit=0', 'limit=101', 'limit=ten', 'unknown=1']) {
        await request(app.getHttpServer()).get(`/players/${ALICE}/demos?${query}`).set('Authorization', auth).expect(400);
      }
    });

    it('invalid demo.parsed → Nack(false), nothing stored', async () => {
      const result = await parsed(ALICE, [], { matchKey: 'abc' });
      expect(result).toBeInstanceOf(Nack);
      expect(await storedPlayers()).toEqual([]);
    });
  });

  it('migration KeyStatsOnSteam64Id: down() restores user_id, up() again restores steam64_id', async () => {
    const db = app.get(DataSource);
    /** "table.column:type" for every user_id / steam64_id column. */
    const keyColumns = async (): Promise<string[]> => {
      const columns: Array<{ table_name: string; column_name: string; data_type: string; character_maximum_length: number | null }> =
        await db.query(
          `SELECT table_name, column_name, data_type, character_maximum_length FROM information_schema.columns
            WHERE column_name IN ('user_id', 'steam64_id') ORDER BY table_name`,
        );
      return columns.map((c) => {
        const length = c.character_maximum_length === null ? '' : `(${c.character_maximum_length})`;
        return `${c.table_name}.${c.column_name}:${c.data_type}${length}`;
      });
    };
    const demoColumns = [
      'demo_matches.steam64_id:character varying(17)',
      'registered_players.steam64_id:character varying(17)',
    ];
    const steam64Columns = [
      'player_competitive_ranks.steam64_id:character varying(17)',
      'player_matches.steam64_id:character varying(17)',
      'player_profiles.steam64_id:character varying(17)',
      'profile_snapshots.steam64_id:character varying(17)',
    ];
    expect(await keyColumns()).toEqual([...steam64Columns, ...demoColumns].sort());

    await db.undoLastMigration(); // AddDemoMatches: drops only its own two tables
    expect(await keyColumns()).toEqual(steam64Columns);
    await db.undoLastMigration();
    expect(await keyColumns()).toEqual([
      'player_competitive_ranks.user_id:uuid',
      'player_matches.user_id:uuid',
      'player_profiles.user_id:uuid',
      'profile_snapshots.user_id:uuid',
    ]);

    await db.runMigrations();
    expect(await keyColumns()).toEqual([...steam64Columns, ...demoColumns].sort());
    // The app still works on the re-created schema.
    await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5));
    await request(app.getHttpServer())
      .get(`/players/${ALICE}`)
      .set('Authorization', `Bearer ${await token()}`)
      .expect(200);
  });
});
