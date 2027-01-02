import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { JWT_KEY_SET } from 'auth';
import type { PlayerProfileUpdatedEvent } from 'contracts';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { PlayerProfileUpdatedListener } from './../src/events/player-profile-updated.listener.js';
import { TeammatesImportedListener } from './../src/events/teammates-imported.listener.js';
import { UserDeletedListener } from './../src/events/user-deleted.listener.js';
import { MessagingModule } from './../src/messaging/messaging.module.js';

/**
 * Integration test: the whole app against a REAL Postgres 17 (Testcontainers, needs Docker).
 * Fakes: RabbitMQ (listeners are called directly) and Keycloak (tokens signed with a test key).
 */

const ISSUER = 'https://keycloak.test/realms/mappick';
/** Keycloak user ids, in the order Postgres sorts them. */
const ALICE = 'aaaaaaaa-0000-4000-8000-000000000001';
const BOB = 'bbbbbbbb-0000-4000-8000-000000000002';
const CARL = 'cccccccc-0000-4000-8000-000000000003';
const ALICE_STEAM = '76561198000000001';
const BOB_STEAM = '76561198000000002';
const CARL_STEAM = '76561198000000003';
const NEW_STEAM = '76561198000000009';

/** Replaces MessagingModule: nothing subscribes to real queues. */
@Global()
@Module({
  providers: [{ provide: AmqpConnection, useValue: { publish: vi.fn() } }],
  exports: [AmqpConnection],
})
class FakeMessagingModule {}

describe('friend-service (e2e, real Postgres)', () => {
  let postgres: StartedPostgreSqlContainer;
  let app: INestApplication<App>;
  let privateKey: CryptoKey;

  const sql = (query: string, params: unknown[] = []) => app.get(DataSource).query(query, params);

  /** Sends a request as this user. */
  async function send(method: 'get' | 'post' | 'patch' | 'delete', path: string, userId: string, body?: object) {
    const token = await new SignJWT({ sub: userId })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    return request(app.getHttpServer())[method](path).auth(token, { type: 'bearer' }).send(body);
  }

  /** A time today. Later minutes are newer events. */
  const at = (minute: number) => new Date(Date.UTC(2027, 0, 2, 12, minute)).toISOString();

  function profile(
    userId: string,
    steam64Id: string | null,
    displayName: string | null,
    minute: number,
  ): PlayerProfileUpdatedEvent {
    return { eventId: `evt-${userId}-${minute}`, occurredAt: at(minute), userId, steam64Id, displayName };
  }
  const profileUpdated = (...args: Parameters<typeof profile>) =>
    app.get(PlayerProfileUpdatedListener).handle(profile(...args));
  const userDeleted = (userId: string, minute: number) =>
    app.get(UserDeletedListener).handle({ eventId: `del-${userId}-${minute}`, occurredAt: at(minute), userId });

  /** teammates.imported for this member: { steam64Id: matches }. */
  const teammatesImported = (userId: string, steam64Id: string, list: Record<string, number>) =>
    app.get(TeammatesImportedListener).handle({
      eventId: `team-${userId}`,
      occurredAt: at(0),
      userId,
      steam64Id,
      teammates: Object.entries(list).map(([id, matches]) => ({ steam64Id: id, matches })),
    });

  const member = async (userId: string) => (await sql('SELECT * FROM members WHERE user_id = $1', [userId]))[0];
  const count = async (table: string) => (await sql(`SELECT count(*)::int AS n FROM ${table}`))[0].n;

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
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
  });

  beforeEach(() => sql('TRUNCATE members, removed_members, friendships, teammates'));

  describe('public routes', () => {
    it('GET /health → 200 without a token, database up', () =>
      request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok', database: 'up' }));

    it('GET /docs → Swagger UI opens without a token', () =>
      request(app.getHttpServer()).get('/docs').expect(200).expect('Content-Type', /html/));
  });

  describe('/me', () => {
    it('401 without a token', async () => {
      await request(app.getHttpServer()).get('/me').expect(401);
      await request(app.getHttpServer()).patch('/me').send({ discoverable: true }).expect(401);
      await request(app.getHttpServer()).post('/me/code').expect(401);
    });

    it('not a member: GET → 404, the others → 409 NOT_A_MEMBER', async () => {
      expect((await send('get', '/me', ALICE)).status).toBe(404);
      for (const res of [
        await send('patch', '/me', ALICE, { discoverable: true }),
        await send('post', '/me/code', ALICE),
      ]) {
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('NOT_A_MEMBER');
      }
    });

    it('GET → exactly the fields in the API document, discoverable off from the start', async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Åsa 玩家', 0);
      const res = await send('get', '/me', ALICE);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        displayName: 'Åsa 玩家',
        friendCode: expect.stringMatching(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/),
        discoverable: false,
      });
    });

    it('PATCH → changes only the caller', async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      await profileUpdated(BOB, BOB_STEAM, 'Bob', 0);
      const res = await send('patch', '/me', ALICE, { discoverable: true });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ displayName: 'Alice', discoverable: true });
      expect((await member(BOB)).discoverable).toBe(false);
    });

    it.each([
      ['empty', {}],
      ['a string', { discoverable: 'true' }],
      ['null', { discoverable: null }],
      ['an unknown field', { discoverable: true, displayName: 'Eve' }],
    ])('PATCH with an invalid body (%s) → 400', async (_, body) => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      expect((await send('patch', '/me', ALICE, body)).status).toBe(400);
    });

    it('POST /me/code → 201 with a new code', async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      const before = (await send('get', '/me', ALICE)).body;
      const res = await send('post', '/me/code', ALICE);
      expect(res.status).toBe(201);
      expect(res.body.friendCode).not.toBe(before.friendCode);
      expect((await send('get', '/me', ALICE)).body).toEqual(res.body);
    });
  });

  describe('events from user-service', () => {
    /** Alice is friends with Bob, has a request from Carl, and she and Bob have each other as teammates. */
    async function aliceWithConnections() {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      await profileUpdated(BOB, BOB_STEAM, 'Bob', 0);
      await profileUpdated(CARL, CARL_STEAM, 'Carl', 0);
      await sql(
        `INSERT INTO friendships (user_a, user_b, requested_by, status)
         VALUES ($1, $2, $1, 'ACCEPTED'), ($1, $3, $3, 'PENDING'), ($2, $3, $2, 'ACCEPTED')`,
        [ALICE, BOB, CARL],
      );
      await sql('INSERT INTO teammates (user_id, teammate_id, matches) VALUES ($1, $2, 5), ($2, $1, 5), ($2, $3, 4)', [ALICE, BOB, CARL]);
    }

    it('the same profile event twice → one member, same friend code', async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      const before = await member(ALICE);
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      expect(await member(ALICE)).toEqual(before);
      expect(await count('members')).toBe(1);
    });

    it('a new name → friend code, discoverable and friends are kept', async () => {
      await aliceWithConnections();
      await send('patch', '/me', ALICE, { discoverable: true });
      const before = await member(ALICE);
      await profileUpdated(ALICE, ALICE_STEAM, 'Alicia', 1);
      expect(await member(ALICE)).toEqual({ ...before, display_name: 'Alicia', profile_changed_at: new Date(at(1)) });
      expect(await count('friendships')).toBe(3);
      expect(await count('teammates')).toBe(3);
    });

    it('an older event after a newer one → skipped', async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'New', 5);
      await profileUpdated(ALICE, NEW_STEAM, 'Old', 4);
      await profileUpdated(ALICE, null, null, 3);
      expect(await member(ALICE)).toMatchObject({ display_name: 'New', steam64_id: ALICE_STEAM });
    });

    it("a changed Steam64 ID → the member's friends, requests and teammates are gone, others' are kept", async () => {
      await aliceWithConnections();
      const before = await member(ALICE);
      await profileUpdated(ALICE, NEW_STEAM, 'Alice', 1);
      expect(await member(ALICE)).toMatchObject({ steam64_id: NEW_STEAM, friend_code: before.friend_code });
      expect(await sql('SELECT user_a, user_b FROM friendships')).toEqual([{ user_a: BOB, user_b: CARL }]);
      expect(await sql('SELECT user_id, teammate_id FROM teammates')).toEqual([{ user_id: BOB, teammate_id: CARL }]);
    });

    it('a Steam64 ID that another member still has → the old row is deleted', async () => {
      await aliceWithConnections();
      await profileUpdated(BOB, ALICE_STEAM, 'Bob', 1);
      expect(await member(ALICE)).toBeUndefined();
      expect(await member(BOB)).toMatchObject({ steam64_id: ALICE_STEAM });
      // Alice's next event creates her again: she was never removed on purpose.
      await profileUpdated(ALICE, NEW_STEAM, 'Alice', 2);
      expect(await member(ALICE)).toMatchObject({ steam64_id: NEW_STEAM });
    });

    it('a late event with a Steam64 ID that now belongs to someone else → skipped, the new owner stays', async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      await profileUpdated(BOB, BOB_STEAM, 'Bob', 0);
      // Alice changed her ID (minute 2, not here yet) and Bob linked her old one (minute 3).
      await profileUpdated(BOB, ALICE_STEAM, 'Bob', 3);
      const bob = await member(BOB);
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 1);
      expect(await member(BOB)).toEqual(bob);
      await profileUpdated(ALICE, NEW_STEAM, 'Alice', 2);
      expect(await member(ALICE)).toMatchObject({ steam64_id: NEW_STEAM });
      expect(await member(BOB)).toEqual(bob);
    });

    it('withdrawn consent → everything about the member is deleted, also when sent twice', async () => {
      await aliceWithConnections();
      await profileUpdated(ALICE, null, null, 1);
      await profileUpdated(ALICE, null, null, 1);
      expect(await member(ALICE)).toBeUndefined();
      expect(await count('friendships')).toBe(1); // Bob and Carl
      expect(await count('teammates')).toBe(1);
      expect(await sql('SELECT * FROM removed_members')).toEqual([{ user_id: ALICE, removed_at: new Date(at(1)) }]);
    });

    it('user.deleted twice → everything about the member is deleted; fine for someone who never was one', async () => {
      await aliceWithConnections();
      await userDeleted(ALICE, 1);
      await userDeleted(ALICE, 1);
      expect(await member(ALICE)).toBeUndefined();
      expect(await count('friendships')).toBe(1);
      expect(await count('teammates')).toBe(1);

      await sql('TRUNCATE members, removed_members CASCADE');
      await expect(userDeleted(ALICE, 1)).resolves.toBeUndefined();
      expect(await count('removed_members')).toBe(1);
    });

    it('a profile event that arrives after the user was deleted → the user does not come back', async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      await userDeleted(ALICE, 5);
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 4);
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 5);
      expect(await member(ALICE)).toBeUndefined();
    });

    it('a user who comes back after deleting is a new member, and the old user.deleted does not remove them', async () => {
      await userDeleted(ALICE, 1);
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 2);
      await userDeleted(ALICE, 1);
      expect(await member(ALICE)).toMatchObject({ display_name: 'Alice' });
    });

    it('an older profile event that arrives in the middle of a deletion waits, and is then skipped', async () => {
      const { profileEvent } = await app.get(DataSource).transaction(async (deletion) => {
        // A deletion that has done its work but is not committed yet, so others can't see it.
        await deletion.query('LOCK TABLE members IN SHARE ROW EXCLUSIVE MODE');
        await deletion.query('INSERT INTO removed_members (user_id, removed_at) VALUES ($1, $2)', [ALICE, at(5)]);
        const profileEvent = profileUpdated(ALICE, ALICE_STEAM, 'Alice', 4);
        await new Promise((resolve) => setTimeout(resolve, 200)); // time to get as far as it can
        return { profileEvent }; // in an object: a bare promise would be awaited before the commit
      });
      await profileEvent;
      expect(await member(ALICE)).toBeUndefined();
    });
  });

  describe('requests and friends', () => {
    /** Sends a request with the other member's friend code. */
    async function sendTo(from: string, to: string) {
      return send('post', '/requests', from, { friendCode: (await member(to)).friend_code });
    }
    const friendsOf = async (userId: string) => (await send('get', '/', userId)).body;
    const requestsOf = async (userId: string) => (await send('get', '/requests', userId)).body;
    const isoDate = expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/);

    /** Gives this member unanswered requests to people who exist only for this. */
    async function fillRequests(userId: string, amount: number) {
      await sql(
        `INSERT INTO members (user_id, steam64_id, display_name, friend_code, profile_changed_at)
         SELECT ('ffffffff-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '765611990' || lpad(n::text, 8, '0'),
                'Filler', 'F' || lpad(n::text, 7, '0'), now()
         FROM generate_series(1, $1::int) n`,
        [amount],
      );
      await sql(
        `INSERT INTO friendships (user_a, user_b, requested_by, status)
         SELECT $1, user_id, $1, 'PENDING' FROM members WHERE display_name = 'Filler'`,
        [userId],
      );
    }

    beforeEach(async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      await profileUpdated(BOB, BOB_STEAM, 'Bob', 0);
      await profileUpdated(CARL, CARL_STEAM, 'Carl', 0);
    });

    it('401 without a token', async () => {
      const server = app.getHttpServer();
      await request(server).get('/').expect(401);
      await request(server).delete(`/${BOB}`).expect(401);
      await request(server).get('/requests').expect(401);
      await request(server).post('/requests').send({ friendCode: '7K4Q-92XD' }).expect(401);
      await request(server).post(`/requests/${BOB}/accept`).expect(401);
      await request(server).delete(`/requests/${BOB}`).expect(401);
    });

    it('409 NOT_A_MEMBER on every route', async () => {
      await userDeleted(ALICE, 1);
      for (const res of [
        await send('get', '/', ALICE),
        await send('delete', `/${BOB}`, ALICE),
        await send('get', '/requests', ALICE),
        await sendTo(ALICE, BOB),
        await send('post', `/requests/${BOB}/accept`, ALICE),
        await send('delete', `/requests/${BOB}`, ALICE),
      ]) {
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('NOT_A_MEMBER');
      }
    });

    it('400 for an invalid code or ID', async () => {
      for (const body of [{}, { friendCode: 'ABC' }, { friendCode: 'ABCD-EFG0' }, { friendCode: 12345678 }]) {
        expect((await send('post', '/requests', ALICE, body)).status).toBe(400);
      }
      expect((await send('post', '/requests/bob/accept', ALICE)).status).toBe(400);
      expect((await send('delete', '/requests/bob', ALICE)).status).toBe(400);
      expect((await send('delete', '/bob', ALICE)).status).toBe(400);
    });

    it('send → each side sees only the fields in the API document', async () => {
      const res = await sendTo(ALICE, BOB);
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ userId: BOB, displayName: 'Bob', status: 'PENDING' });

      expect(await requestsOf(ALICE)).toEqual({
        received: [],
        sent: [{ userId: BOB, displayName: 'Bob', createdAt: isoDate }],
      });
      expect(await requestsOf(BOB)).toEqual({
        received: [{ userId: ALICE, displayName: 'Alice', steam64Id: ALICE_STEAM, matchesTogether: null, createdAt: isoDate }],
        sent: [],
      });
      expect(await friendsOf(ALICE)).toEqual([]);
    });

    it('the code works without the dash and in small letters', async () => {
      const friendCode = (await send('get', '/me', BOB)).body.friendCode.toLowerCase();
      expect((await send('post', '/requests', ALICE, { friendCode })).status).toBe(201);
    });

    it('unknown code → 404, own code → OWN_CODE, an old code stops working', async () => {
      const oldCode = (await member(BOB)).friend_code;
      await send('post', '/me/code', BOB);
      expect((await send('post', '/requests', ALICE, { friendCode: oldCode })).status).toBe(404);
      const own = await sendTo(ALICE, ALICE);
      expect(own.status).toBe(409);
      expect(own.body.code).toBe('OWN_CODE');
    });

    it('accept → friends, and both see each other', async () => {
      await sendTo(ALICE, BOB);
      const res = await send('post', `/requests/${ALICE}/accept`, BOB);
      expect(res.status).toBe(204);
      expect(await friendsOf(ALICE)).toEqual([{ userId: BOB, displayName: 'Bob', steam64Id: BOB_STEAM, since: isoDate }]);
      expect(await friendsOf(BOB)).toEqual([{ userId: ALICE, displayName: 'Alice', steam64Id: ALICE_STEAM, since: isoDate }]);
      expect(await requestsOf(BOB)).toEqual({ received: [], sent: [] });
      expect((await sendTo(ALICE, BOB)).body.code).toBe('ALREADY_FRIENDS');
      expect((await send('post', `/requests/${ALICE}/accept`, BOB)).status).toBe(404); // no request any more
      expect((await send('delete', `/requests/${ALICE}`, BOB)).status).toBe(404); // friends are not a request
    });

    it('accepting your own request, or as a third person → 404', async () => {
      await sendTo(ALICE, BOB);
      expect((await send('post', `/requests/${BOB}/accept`, ALICE)).status).toBe(404);
      expect((await send('post', `/requests/${ALICE}/accept`, CARL)).status).toBe(404);
      expect((await send('post', `/requests/${BOB}/accept`, CARL)).status).toBe(404);
      expect((await send('post', `/requests/${ALICE}/accept`, ALICE)).status).toBe(404);
      expect(await friendsOf(ALICE)).toEqual([]);
    });

    it('decline → gone, and the sender can ask again', async () => {
      await sendTo(ALICE, BOB);
      expect((await sendTo(ALICE, BOB)).body.code).toBe('ALREADY_SENT');
      expect((await send('delete', `/requests/${ALICE}`, CARL)).status).toBe(404); // not Carl's request
      expect((await send('delete', `/requests/${ALICE}`, BOB)).status).toBe(204);
      expect((await send('delete', `/requests/${ALICE}`, BOB)).status).toBe(404);
      expect((await sendTo(ALICE, BOB)).status).toBe(201);
    });

    it('take back → gone for both', async () => {
      await sendTo(ALICE, BOB);
      expect((await send('delete', `/requests/${BOB}`, ALICE)).status).toBe(204);
      expect(await requestsOf(BOB)).toEqual({ received: [], sent: [] });
    });

    it('remove a friend → gone for both; an unanswered request is not a friend', async () => {
      await sendTo(ALICE, BOB);
      expect((await send('delete', `/${ALICE}`, BOB)).status).toBe(404);
      await send('post', `/requests/${ALICE}/accept`, BOB);
      // Capitals in the URL are the same user.
      expect((await send('delete', `/${ALICE.toUpperCase()}`, BOB)).status).toBe(204);
      expect(await friendsOf(ALICE)).toEqual([]);
      expect((await send('delete', `/${BOB}`, ALICE)).status).toBe(404);
    });

    it('sending to someone who has already sent → friends at once', async () => {
      await sendTo(ALICE, BOB);
      const res = await sendTo(BOB, ALICE);
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ userId: ALICE, displayName: 'Alice', status: 'ACCEPTED' });
      expect(await friendsOf(ALICE)).toHaveLength(1);
    });

    it('both sending at the same time → one row, friends, and no deadlock', async () => {
      for (let round = 0; round < 10; round++) {
        await sql('TRUNCATE friendships');
        const results = await Promise.all([sendTo(ALICE, BOB), sendTo(BOB, ALICE)]);
        expect(results.map((r) => r.status)).toEqual([201, 201]);
        expect(new Set(results.map((r) => r.body.status))).toEqual(new Set(['ACCEPTED', 'PENDING']));
        expect(await count('friendships')).toBe(1);
      }
    });

    it('at most 50 unanswered requests, also when two are sent at the same time', async () => {
      await fillRequests(ALICE, 49);
      const results = await Promise.all([sendTo(ALICE, BOB), sendTo(ALICE, CARL)]);
      expect(new Set(results.map((r) => r.status))).toEqual(new Set([201, 409]));
      expect(results.find((r) => r.status === 409)?.body.code).toBe('TOO_MANY_REQUESTS_SENT');
      expect(await count('friendships')).toBe(50);
    });

    it('accepting by sending back works at the limit', async () => {
      await fillRequests(ALICE, 50);
      await sendTo(BOB, ALICE);
      expect((await sendTo(ALICE, BOB)).body.status).toBe('ACCEPTED');
      expect((await sendTo(ALICE, CARL)).body.code).toBe('TOO_MANY_REQUESTS_SENT');
    });

    it('friends are sorted by name, requests newest first', async () => {
      await profileUpdated(CARL, CARL_STEAM, 'bea', 1); // small b: still before Bob
      await sql(
        `INSERT INTO friendships (user_a, user_b, requested_by, status, created_at, accepted_at)
         VALUES ($1, $2, $2, 'ACCEPTED', $4, $4), ($1, $3, $3, 'ACCEPTED', $5, $5)`,
        [ALICE, BOB, CARL, at(2), at(1)], // Bob is the newest
      );
      expect((await friendsOf(ALICE)).map((f: { displayName: string }) => f.displayName)).toEqual(['bea', 'Bob']);
      await sql(`UPDATE friendships SET status = 'PENDING', accepted_at = NULL`);
      const { received } = await requestsOf(ALICE);
      expect(received.map((r: { displayName: string }) => r.displayName)).toEqual(['Bob', 'bea']);
    });
  });

  describe('suggestions', () => {
    const STRANGER_STEAM = '76561198000000077';
    const suggestionsOf = async (userId: string) => (await send('get', '/suggestions', userId)).body;
    const teammateRows = () => sql('SELECT user_id, teammate_id, matches, hidden FROM teammates ORDER BY teammate_id');
    const setDiscoverable = (userId: string, discoverable: boolean) => send('patch', '/me', userId, { discoverable });

    beforeEach(async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      await profileUpdated(BOB, BOB_STEAM, 'Bob', 0);
      await profileUpdated(CARL, CARL_STEAM, 'Carl', 0);
      await sql('UPDATE members SET discoverable = true');
    });

    it('401 without a token, 400 for an invalid ID, 409 when not a member', async () => {
      const server = app.getHttpServer();
      await request(server).get('/suggestions').expect(401);
      await request(server).post(`/suggestions/${BOB}/request`).expect(401);
      await request(server).delete(`/suggestions/${BOB}`).expect(401);
      expect((await send('post', '/suggestions/bob/request', ALICE)).status).toBe(400);
      expect((await send('delete', '/suggestions/bob', ALICE)).status).toBe(400);

      await userDeleted(ALICE, 1);
      for (const res of [
        await send('get', '/suggestions', ALICE),
        await send('post', `/suggestions/${BOB}/request`, ALICE),
        await send('delete', `/suggestions/${BOB}`, ALICE),
      ]) {
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('NOT_A_MEMBER');
      }
    });

    it('only members are stored: no strangers, and not the sender', async () => {
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6, [STRANGER_STEAM]: 20, [ALICE_STEAM]: 9 });
      expect(await teammateRows()).toEqual([{ user_id: ALICE, teammate_id: BOB, matches: 6, hidden: false }]);
    });

    it('nothing is stored when the sender is not a member, or has another Steam64 ID now', async () => {
      await teammatesImported(ALICE, NEW_STEAM, { [BOB_STEAM]: 6 });
      await userDeleted(ALICE, 1);
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6 });
      expect(await teammateRows()).toEqual([]);
    });

    it('the same event twice → the same rows', async () => {
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6, [CARL_STEAM]: 4 });
      const before = await teammateRows();
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6, [CARL_STEAM]: 4 });
      expect(await teammateRows()).toEqual(before);
    });

    it('the same person twice in one list → stored once', async () => {
      await app.get(TeammatesImportedListener).handle({
        eventId: 'evt',
        occurredAt: at(0),
        userId: ALICE,
        steam64Id: ALICE_STEAM,
        teammates: [BOB_STEAM, BOB_STEAM].map((steam64Id) => ({ steam64Id, matches: 5 })),
      });
      expect(await count('teammates')).toBe(1);
    });

    it("a new list replaces the old one, and leaves other members' lists alone", async () => {
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6, [CARL_STEAM]: 4 });
      await teammatesImported(BOB, BOB_STEAM, { [ALICE_STEAM]: 6 });
      await teammatesImported(ALICE, ALICE_STEAM, { [CARL_STEAM]: 5 });
      expect(await suggestionsOf(ALICE)).toEqual([{ userId: CARL, displayName: 'Carl', matches: 5 }]);
      await teammatesImported(ALICE, ALICE_STEAM, {});
      expect(await teammateRows()).toEqual([{ user_id: BOB, teammate_id: ALICE, matches: 6, hidden: false }]);
    });

    it('at least 3 matches, most matches first, and only the fields in the API document', async () => {
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 3, [CARL_STEAM]: 14 });
      expect(await suggestionsOf(ALICE)).toEqual([
        { userId: CARL, displayName: 'Carl', matches: 14 },
        { userId: BOB, displayName: 'Bob', matches: 3 },
      ]);
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 2, [CARL_STEAM]: 14 });
      expect(await suggestionsOf(ALICE)).toHaveLength(1);
    });

    it.each([
      ['the caller', ALICE],
      ['the other person', BOB],
    ])('nothing is suggested when %s has discoverable off, and no request can be sent', async (_, userId) => {
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6 });
      await setDiscoverable(userId, false);
      expect(await suggestionsOf(ALICE)).toEqual([]);
      expect((await send('post', `/suggestions/${BOB}/request`, ALICE)).status).toBe(404);
      await setDiscoverable(userId, true);
      expect(await suggestionsOf(ALICE)).toHaveLength(1);
    });

    it('a hidden person stays hidden after new imports, also when they were missing from one', async () => {
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6 });
      expect((await send('delete', `/suggestions/${BOB}`, ALICE)).status).toBe(204);
      expect((await send('delete', `/suggestions/${BOB}`, ALICE)).status).toBe(404);
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 8 });
      await teammatesImported(ALICE, ALICE_STEAM, {});
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 9 });
      expect(await suggestionsOf(ALICE)).toEqual([]);
      expect(await teammateRows()).toEqual([{ user_id: ALICE, teammate_id: BOB, matches: 9, hidden: true }]);
    });

    it('send from a suggestion → a request, and nobody suggests the other any more', async () => {
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 6 });
      await teammatesImported(BOB, BOB_STEAM, { [ALICE_STEAM]: 7 });
      const res = await send('post', `/suggestions/${BOB}/request`, ALICE);
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ userId: BOB, displayName: 'Bob', status: 'PENDING' });
      expect(await suggestionsOf(ALICE)).toEqual([]);
      expect(await suggestionsOf(BOB)).toEqual([]);

      await send('post', `/requests/${ALICE}/accept`, BOB);
      expect(await suggestionsOf(ALICE)).toEqual([]);
      expect((await send('post', `/suggestions/${BOB}/request`, ALICE)).status).toBe(404);
    });

    it('someone who is not a suggestion → 404, so a user ID is not enough to send a request', async () => {
      expect((await send('post', `/suggestions/${BOB}/request`, ALICE)).status).toBe(404);
      expect((await send('delete', `/suggestions/${BOB}`, ALICE)).status).toBe(404);
      expect(await count('friendships')).toBe(0);
    });

    it("matchesTogether in a received request comes from the receiver's own import", async () => {
      const friendCode = (await member(ALICE)).friend_code;
      await send('post', '/requests', BOB, { friendCode });
      await send('post', '/requests', CARL, { friendCode });
      await teammatesImported(ALICE, ALICE_STEAM, { [BOB_STEAM]: 1 });
      await teammatesImported(CARL, CARL_STEAM, { [ALICE_STEAM]: 50 });
      const { received } = (await send('get', '/requests', ALICE)).body;
      expect(received).toHaveLength(2);
      expect(received).toContainEqual(expect.objectContaining({ userId: BOB, matchesTogether: 1 }));
      expect(received).toContainEqual(expect.objectContaining({ userId: CARL, matchesTogether: null }));
    });
  });

  describe('the database refuses', () => {
    beforeEach(async () => {
      await profileUpdated(ALICE, ALICE_STEAM, 'Alice', 0);
      await profileUpdated(BOB, BOB_STEAM, 'Bob', 0);
    });
    const insert = (a: string, b: string, by: string) =>
      sql(`INSERT INTO friendships (user_a, user_b, requested_by, status) VALUES ($1, $2, $3, 'PENDING')`, [a, b, by]);

    it('a pair in the wrong order, a pair with yourself, and a request from a third person', async () => {
      await expect(insert(BOB, ALICE, ALICE)).rejects.toThrow('friendships_ordered_pair');
      await expect(insert(ALICE, ALICE, ALICE)).rejects.toThrow('friendships_ordered_pair');
      await profileUpdated(CARL, CARL_STEAM, 'Carl', 0);
      await expect(insert(ALICE, BOB, CARL)).rejects.toThrow('friendships_requested_by');
    });
  });
});
