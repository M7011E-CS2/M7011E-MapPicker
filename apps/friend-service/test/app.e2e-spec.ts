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
