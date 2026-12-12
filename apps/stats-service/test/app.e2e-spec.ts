import { AmqpConnection, Nack } from '@golevelup/nestjs-rabbitmq';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { JWT_KEY_SET } from 'auth';
import type { ImportedMatch, MatchesImportedEvent, ProfileImportedEvent } from 'contracts';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { MatchesImportedListener } from './../src/events/matches-imported.listener.js';
import { ProfileImportedListener } from './../src/events/profile-imported.listener.js';
import { PlayerUnlinkedListener } from './../src/events/player-unlinked.listener.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';

/**
 * Integration test: the whole app against a REAL Postgres 17 (Testcontainers, needs Docker).
 * Migrations, upserts and the per-map GROUP BY run exactly as in production.
 * Fakes: RabbitMQ (listeners are called directly) and Keycloak (tokens signed with a test key,
 * carrying the `steam64_id` claim that user-service adds in the real realm).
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

  /** A token for a user who linked this Steam64 ID; null = no Steam ID linked (no claim). */
  const tokenFor = (steam64Id: string | null) =>
    new SignJWT(steam64Id === null ? { sub: SOME_USER } : { sub: SOME_USER, steam64_id: steam64Id })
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
    await app.get(DataSource).query('TRUNCATE player_matches, profile_snapshots, player_competitive_ranks, player_profiles');
  });

  describe('public routes', () => {
    it('GET /health → 200 without a token, database up', () =>
      request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok', database: 'up' }));

    it('GET /docs-json → the OpenAPI spec lists the stats routes', async () => {
      const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
      expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/me', '/me/history', '/me/maps', '/me/matches', '/health']));
    });
  });

  describe('auth (failure tests)', () => {
    it('GET /me → 401 without a token', () => request(app.getHttpServer()).get('/me').expect(401));

    it('GET /me/maps → 401 with a token that is not from our Keycloak', async () => {
      const foreignKey = (await generateKeyPair('RS256')).privateKey;
      const forged = await new SignJWT({ sub: SOME_USER, steam64_id: ALICE })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setIssuer(ISSUER)
        .setExpirationTime('5m')
        .sign(foreignKey);
      await request(app.getHttpServer()).get('/me/maps').set('Authorization', `Bearer ${forged}`).expect(401);
    });

    it.each(['/me', '/me/history', '/me/maps', '/me/matches'])(
      'GET %s → 404 "No Steam ID linked" with a valid token without the steam64_id claim',
      async (path) => {
        await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5)); // data exists, but not for "no one"
        const res = await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${await tokenFor(null)}`)
          .expect(404);
        expect(res.body.message).toBe('No Steam ID linked');
      },
    );

    it('a malformed steam64_id claim counts as no Steam ID linked (404, not 500)', async () => {
      await request(app.getHttpServer())
        .get('/me/maps')
        .set('Authorization', `Bearer ${await tokenFor('not-a-steam-id')}`)
        .expect(404);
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

  describe('GET /me', () => {
    it('404 when nothing has been imported', async () => {
      await request(app.getHttpServer()).get('/me').set('Authorization', `Bearer ${await tokenFor(ALICE)}`).expect(404);
    });

    it('200 with the imported profile', async () => {
      await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.4333));

      const res = await request(app.getHttpServer())
        .get('/me')
        .set('Authorization', `Bearer ${await tokenFor(ALICE)}`)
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

      const res = await request(app.getHttpServer()).get('/me').set('Authorization', `Bearer ${await tokenFor(ALICE)}`);
      expect(res.body.ranks.competitive).toEqual([
        { mapName: 'de_ancient', rank: 12 },
        { mapName: 'de_nuke', rank: 15 },
      ]);
    });

    it('a newer event overwrites, an older (out-of-order) event does not', async () => {
      await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5));
      await profiles.handle(profileEvent(ALICE, '2026-12-08T13:00:00.000Z', 0.6)); // newer → wins
      await profiles.handle(profileEvent(ALICE, '2026-12-08T11:00:00.000Z', 0.1)); // older → ignored

      const res = await request(app.getHttpServer()).get('/me').set('Authorization', `Bearer ${await tokenFor(ALICE)}`);
      expect(res.body.winrate).toBe(0.6);
    });
  });

  describe('GET /me/history', () => {
    it('one entry per import, oldest first, including out-of-order and without duplicates', async () => {
      const at12 = profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5);
      await profiles.handle(at12);
      await profiles.handle(profileEvent(ALICE, '2026-12-08T13:00:00.000Z', 0.6));
      await profiles.handle(profileEvent(ALICE, '2026-12-08T11:00:00.000Z', 0.4)); // late, still history
      await profiles.handle(at12); // duplicate delivery

      const res = await request(app.getHttpServer())
        .get('/me/history')
        .set('Authorization', `Bearer ${await tokenFor(ALICE)}`)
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
        .get('/me/history?from=2026-12-02T00:00:00Z&to=2026-12-08T00:00:00Z')
        .set('Authorization', `Bearer ${await tokenFor(ALICE)}`)
        .expect(200);
      expect(res.body.map((s: { winrate: number }) => s.winrate)).toEqual([0.5]);
    });

    it('400 when from is not a date', async () => {
      await request(app.getHttpServer())
        .get('/me/history?from=yesterday')
        .set('Authorization', `Bearer ${await tokenFor(ALICE)}`)
        .expect(400);
    });
  });

  describe('GET /me/matches', () => {
    it("newest first, with Leetify's per-match values, optionally one map", async () => {
      await matches.handle(
        matchesEvent(ALICE, [
          match('m1', 'de_inferno', 'win', '2026-12-01T20:00:00.000Z'),
          match('m2', 'de_nuke', 'loss', '2026-12-03T20:00:00.000Z'),
          match('m3', 'de_inferno', 'loss', '2026-12-02T20:00:00.000Z'),
        ]),
      );
      const auth = `Bearer ${await tokenFor(ALICE)}`;

      const all = await request(app.getHttpServer()).get('/me/matches').set('Authorization', auth).expect(200);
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
        .get('/me/matches?map=de_inferno&limit=1')
        .set('Authorization', auth)
        .expect(200);
      expect(inferno.body.map((m: { matchId: string }) => m.matchId)).toEqual(['m3']);
    });

    it.each(['limit=0', 'limit=201', 'limit=ten', 'unknown=1'])('400 on invalid query (%s)', async (query) => {
      await request(app.getHttpServer())
        .get(`/me/matches?${query}`)
        .set('Authorization', `Bearer ${await tokenFor(ALICE)}`)
        .expect(400);
    });
  });

  describe('GET /me/maps', () => {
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
        .get('/me/maps')
        .set('Authorization', `Bearer ${await tokenFor(ALICE)}`)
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

      const res = await request(app.getHttpServer()).get('/me/maps').set('Authorization', `Bearer ${await tokenFor(ALICE)}`);
      expect(res.body).toEqual([expect.objectContaining({ mapName: 'de_nuke', matches: 3, wins: 2, losses: 1 })]);
    });

    it('a re-import fills in the details of matches stored before they existed', async () => {
      await matches.handle(matchesEvent(ALICE, [oldMatch('m1', 'de_mirage')]));
      const auth = `Bearer ${await tokenFor(ALICE)}`;

      let res = await request(app.getHttpServer()).get('/me/maps').set('Authorization', auth);
      expect(res.body[0]).toMatchObject({ headshotPercentage: null, averageDamagePerRound: null, multi3k: 0 });

      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_mirage', 'win')]));
      res = await request(app.getHttpServer()).get('/me/maps').set('Authorization', auth);
      expect(res.body[0]).toMatchObject({ matches: 1, headshotPercentage: 0.5, averageDamagePerRound: 80, multi3k: 1 });

      // An old-shape event never blanks the details out again.
      await matches.handle(matchesEvent(ALICE, [oldMatch('m1', 'de_mirage')]));
      res = await request(app.getHttpServer()).get('/me/maps').set('Authorization', auth);
      expect(res.body[0]).toMatchObject({ headshotPercentage: 0.5 });
    });

    it('ratios only count matches that have the details', async () => {
      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_vertigo', 'win'), oldMatch('m2', 'de_vertigo')]));
      const res = await request(app.getHttpServer()).get('/me/maps').set('Authorization', `Bearer ${await tokenFor(ALICE)}`);
      // m2 has no headshot or damage data, so only m1's 20 kills / 20 rounds count.
      expect(res.body[0]).toMatchObject({ matches: 2, kills: 40, headshotPercentage: 0.5, averageDamagePerRound: 80 });
    });

    it("only returns the caller's own matches", async () => {
      await matches.handle(matchesEvent(ALICE, [match('m1', 'de_inferno', 'win')]));
      await matches.handle(matchesEvent(BOB, [match('m1', 'de_ancient', 'loss')])); // same match, other player

      const res = await request(app.getHttpServer()).get('/me/maps').set('Authorization', `Bearer ${await tokenFor(BOB)}`);
      expect(res.body).toEqual([expect.objectContaining({ mapName: 'de_ancient', matches: 1, losses: 1 })]);
    });

    it('[] when nothing has been imported', async () => {
      const res = await request(app.getHttpServer())
        .get('/me/maps')
        .set('Authorization', `Bearer ${await tokenFor(ALICE)}`)
        .expect(200);
      expect(res.body).toEqual([]);
    });
  });

  it("player.unlinked removes that player's profile, history, ranks and matches, and nobody else's", async () => {
    await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5));
    await matches.handle(matchesEvent(ALICE, [match('m1', 'de_inferno', 'win')]));
    await profiles.handle(profileEvent(BOB, '2026-12-08T12:00:00.000Z', 0.5));
    await matches.handle(matchesEvent(BOB, [match('m1', 'de_inferno', 'loss')]));

    await unlinks.handle({ eventId: 'unlink-1', occurredAt: '2026-12-08T14:00:00.000Z', steam64Id: ALICE });

    const alice = `Bearer ${await tokenFor(ALICE)}`;
    await request(app.getHttpServer()).get('/me').set('Authorization', alice).expect(404);
    await request(app.getHttpServer()).get('/me/maps').set('Authorization', alice).expect(200).expect([]);
    await request(app.getHttpServer()).get('/me/history').set('Authorization', alice).expect(200).expect([]);
    await request(app.getHttpServer()).get('/me/matches').set('Authorization', alice).expect(200).expect([]);
    const db = app.get(DataSource);
    expect(await db.query('SELECT 1 FROM player_competitive_ranks WHERE steam64_id = $1', [ALICE])).toEqual([]);
    const bob = `Bearer ${await tokenFor(BOB)}`;
    await request(app.getHttpServer()).get('/me').set('Authorization', bob).expect(200);
    const bobMaps = await request(app.getHttpServer()).get('/me/maps').set('Authorization', bob).expect(200);
    expect(bobMaps.body).toEqual([expect.objectContaining({ mapName: 'de_inferno', matches: 1 })]);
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
    const steam64Columns = [
      'player_competitive_ranks.steam64_id:character varying(17)',
      'player_matches.steam64_id:character varying(17)',
      'player_profiles.steam64_id:character varying(17)',
      'profile_snapshots.steam64_id:character varying(17)',
    ];
    expect(await keyColumns()).toEqual(steam64Columns);

    await db.undoLastMigration();
    expect(await keyColumns()).toEqual([
      'player_competitive_ranks.user_id:uuid',
      'player_matches.user_id:uuid',
      'player_profiles.user_id:uuid',
      'profile_snapshots.user_id:uuid',
    ]);

    await db.runMigrations();
    expect(await keyColumns()).toEqual(steam64Columns);
    // The app still works on the re-created schema.
    await profiles.handle(profileEvent(ALICE, '2026-12-08T12:00:00.000Z', 0.5));
    await request(app.getHttpServer()).get('/me').set('Authorization', `Bearer ${await tokenFor(ALICE)}`).expect(200);
  });
});
