import { zstdCompressSync } from 'node:zlib';
import type { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuthUser } from 'auth';
import { EXCHANGE, Events } from 'contracts';
import type { DataSource, Repository } from 'typeorm';
import type { StorageService } from '../storage/storage.service.js';
import type { DemoUpload } from './demo-upload.entity.js';
import { CREATE_LOCK_KEY, DemosService, PARSER_QUEUE } from './demos.service.js';

const STEAM64_ID = '76561198034202275';
const DEMO_ID = '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a';
const KEY = `${STEAM64_ID}/${DEMO_ID}.dem`;
const MB = 1024 * 1024;
const HEADER = Buffer.from('PBDEMS2\0', 'latin1');

const user: AuthUser = { userId: 'b6f1c7e2-0000-4000-8000-000000000001', roles: [], steam64Id: STEAM64_ID };
const userWithoutSteam: AuthUser = { ...user, steam64Id: null };

function demoRow(overrides: Partial<DemoUpload> = {}): DemoUpload {
  return {
    id: DEMO_ID,
    steam64Id: STEAM64_ID,
    sizeBytes: 100 * MB,
    status: 'PENDING',
    failReason: null,
    createdAt: new Date('2026-12-21T10:00:00Z'),
    queuedAt: null,
    publishedAt: null,
    parseStartedAt: null,
    finishedAt: null,
    jobMs: null,
    playedAt: null,
    ...overrides,
  };
}

/** What a conditional UPDATE … RETURNING gives back for this demo (BIGINT comes back as a string). */
function changed(status: DemoUpload['status'], failReason: DemoUpload['failReason'] = null) {
  return { id: DEMO_ID, steam64Id: STEAM64_ID, sizeBytes: String(100 * MB), status, failReason, playedAt: null as Date | null };
}

describe('DemosService', () => {
  let repo: { query: ReturnType<typeof vi.fn>; find: ReturnType<typeof vi.fn>; findOneBy: ReturnType<typeof vi.fn> };
  let manager: { query: ReturnType<typeof vi.fn>; insert: ReturnType<typeof vi.fn> };
  let dataSource: { transaction: ReturnType<typeof vi.fn> };
  let storage: {
    getSignedUploadUrl: ReturnType<typeof vi.fn>;
    getObjectSize: ReturnType<typeof vi.fn>;
    readFirstBytes: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    deleteAllWithPrefix: ReturnType<typeof vi.fn>;
  };
  let channel: { checkQueue: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
  let amqp: { publish: ReturnType<typeof vi.fn>; connection: { createChannel: ReturnType<typeof vi.fn> } | undefined };
  let settings: Record<string, string>;

  const makeService = () =>
    new DemosService(
      repo as unknown as Repository<DemoUpload>,
      dataSource as unknown as DataSource,
      storage as unknown as StorageService,
      amqp as unknown as AmqpConnection,
      { get: (key: string) => settings[key] } as unknown as ConfigService,
    );

  /** repo.query answers by SQL text: the first matching pattern wins, anything else = "no row". */
  function answerQueries(routes: [RegExp, unknown][]) {
    repo.query.mockImplementation(async (sql: string) => {
      for (const [pattern, result] of routes) if (pattern.test(sql)) return result;
      return [[], 0];
    });
  }

  /** The routing keys published, in order. */
  const publishedKeys = () => amqp.publish.mock.calls.map((call) => call[1] as string);
  const publishedEvent = (routingKey: string) => amqp.publish.mock.calls.find((call) => call[1] === routingKey)?.[2];

  beforeEach(() => {
    repo = { query: vi.fn().mockResolvedValue([[], 0]), find: vi.fn().mockResolvedValue([]), findOneBy: vi.fn() };
    manager = {
      query: vi.fn().mockImplementation(async (sql: string) =>
        sql.includes('pg_advisory_xact_lock') ? [{}] : [{ userActive: 0, totalBytes: '0' }],
      ),
      insert: vi.fn().mockResolvedValue(undefined),
    };
    dataSource = { transaction: vi.fn(async (work: (m: typeof manager) => Promise<unknown>) => work(manager)) };
    storage = {
      getSignedUploadUrl: vi.fn().mockResolvedValue({ url: 'https://files.example.com/signed', expiresAt: new Date('2026-12-21T10:15:00Z') }),
      getObjectSize: vi.fn().mockResolvedValue(100 * MB),
      readFirstBytes: vi.fn().mockResolvedValue(HEADER),
      delete: vi.fn().mockResolvedValue(undefined),
      deleteAllWithPrefix: vi.fn().mockResolvedValue(undefined),
    };
    channel = { checkQueue: vi.fn().mockResolvedValue({ consumerCount: 2 }), close: vi.fn().mockResolvedValue(undefined) };
    amqp = { publish: vi.fn().mockResolvedValue(true), connection: { createChannel: vi.fn().mockResolvedValue(channel) } };
    settings = {};
  });

  describe('configuration', () => {
    it('refuses to start with an invalid number', () => {
      settings.DEMO_MAX_ACTIVE_PER_USER = 'three';
      expect(() => makeService()).toThrow('DEMO_MAX_ACTIVE_PER_USER');
    });

    it('refuses zero', () => {
      settings.DEMO_MAX_TOTAL_BYTES = '0';
      expect(() => makeService()).toThrow('DEMO_MAX_TOTAL_BYTES');
    });
  });

  describe('create', () => {
    it('stores a PENDING row under the quota lock, then returns a signed link for the exact size', async () => {
      const result = await makeService().create(user, 100 * MB);

      expect(result).toEqual({
        demoId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        uploadUrl: 'https://files.example.com/signed',
        expiresAt: new Date('2026-12-21T10:15:00Z'),
      });
      // The lock comes first, inside the transaction.
      expect(manager.query.mock.calls[0]).toEqual(['SELECT pg_advisory_xact_lock($1)', [CREATE_LOCK_KEY]]);
      expect(manager.query.mock.calls[1][1]).toEqual([STEAM64_ID]);
      expect(manager.insert).toHaveBeenCalledWith(expect.anything(), {
        id: result.demoId,
        steam64Id: STEAM64_ID,
        sizeBytes: 100 * MB,
        status: 'PENDING',
        playedAt: null,
      });
      expect(storage.getSignedUploadUrl).toHaveBeenCalledWith(`${STEAM64_ID}/${result.demoId}.dem`, 100 * MB);
      // Signed only after the transaction (insert) is done.
      expect(manager.insert.mock.invocationCallOrder[0]).toBeLessThan(storage.getSignedUploadUrl.mock.invocationCallOrder[0]);
    });

    describe('playedAt', () => {
      const NOW = Date.parse('2026-12-21T10:00:00.000Z');
      const MINUTE = 60_000;
      const DAY = 24 * 60 * MINUTE;
      beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }));
      afterEach(() => void vi.useRealTimers());
      const storedFor = async (playedAt?: string) => {
        await makeService().create(user, 100 * MB, playedAt);
        return (manager.insert.mock.calls[0][1] as { playedAt: Date | null }).playedAt;
      };

      it.each([
        ['exactly 5 minutes ahead', NOW + 5 * MINUTE],
        ['now', NOW],
        ['exactly 365 days ago', NOW - 365 * DAY],
      ])('keeps %s', async (_, time) => {
        expect(await storedFor(new Date(time).toISOString())).toEqual(new Date(time));
      });

      it.each([
        ['more than 5 minutes ahead', new Date(NOW + 5 * MINUTE + 1).toISOString()],
        ['more than 365 days ago', new Date(NOW - 365 * DAY - 1).toISOString()],
        ['an unreadable date', '2026-W51'],
        ['no value', undefined],
      ])('ignores %s without rejecting the upload', async (_, value) => {
        expect(await storedFor(value)).toBeNull();
      });
    });

    it('409 when the caller has no Steam64 ID, nothing stored', async () => {
      await expect(makeService().create(userWithoutSteam, 100 * MB)).rejects.toBeInstanceOf(ConflictException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('429 when the user already has 3 active demos (default), nothing stored or signed', async () => {
      manager.query.mockImplementation(async (sql: string) =>
        sql.includes('pg_advisory_xact_lock') ? [{}] : [{ userActive: 3, totalBytes: '0' }],
      );
      const error = await makeService().create(user, 100 * MB).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(429);
      expect(manager.insert).not.toHaveBeenCalled();
      expect(storage.getSignedUploadUrl).not.toHaveBeenCalled();
    });

    it('uses DEMO_MAX_ACTIVE_PER_USER from the environment', async () => {
      settings.DEMO_MAX_ACTIVE_PER_USER = '1';
      manager.query.mockImplementation(async (sql: string) =>
        sql.includes('pg_advisory_xact_lock') ? [{}] : [{ userActive: 1, totalBytes: '0' }],
      );
      await expect(makeService().create(user, 100 * MB)).rejects.toBeInstanceOf(HttpException);
    });

    it('429 when this demo would push the total over 5 GiB (default)', async () => {
      manager.query.mockImplementation(async (sql: string) =>
        sql.includes('pg_advisory_xact_lock') ? [{}] : [{ userActive: 0, totalBytes: String(5 * 1024 * MB - 50 * MB) }],
      );
      const error = await makeService().create(user, 100 * MB).catch((e: unknown) => e);
      expect((error as HttpException).getStatus()).toBe(429);
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('accepts a demo that fills the total exactly', async () => {
      manager.query.mockImplementation(async (sql: string) =>
        sql.includes('pg_advisory_xact_lock') ? [{}] : [{ userActive: 0, totalBytes: String(5 * 1024 * MB - 100 * MB) }],
      );
      await expect(makeService().create(user, 100 * MB)).resolves.toBeDefined();
    });
  });

  describe('list', () => {
    it("returns the caller's demos newest first, without internal fields", async () => {
      repo.find.mockResolvedValue([demoRow({ status: 'PARSED', jobMs: 4000, publishedAt: new Date() })]);
      const result = await makeService().list(user, 20);

      expect(repo.find).toHaveBeenCalledWith({ where: { steam64Id: STEAM64_ID }, order: { createdAt: 'DESC' }, take: 20 });
      expect(result).toHaveLength(1);
      expect(Object.keys(result[0]).sort()).toEqual(
        ['createdAt', 'failReason', 'finishedAt', 'id', 'parseStartedAt', 'playedAt', 'queuedAt', 'sizeBytes', 'status'].sort(),
      );
    });

    it('409 when the caller has no Steam64 ID', async () => {
      await expect(makeService().list(userWithoutSteam, 20)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('get', () => {
    const queued = () => demoRow({ status: 'QUEUED', queuedAt: new Date('2026-12-21T10:01:00Z') });

    beforeEach(() => {
      answerQueries([
        [/regr_slope/, [{ rows: 0, intercept: null, slope: null }]], // → defaults: 2 s + 20 ms/MiB
        [/queued_at < \$1/, [{ count: 2, bytes: 200 * MB, processingElapsedMs: 0 }]],
      ]);
    });

    it('404 for a demo that is not the caller\'s (or does not exist): looked up by id AND owner', async () => {
      repo.findOneBy.mockResolvedValue(null);
      await expect(makeService().get(user, DEMO_ID)).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.findOneBy).toHaveBeenCalledWith({ id: DEMO_ID, steam64Id: STEAM64_ID });
    });

    it('a finished demo has no queue position or estimate', async () => {
      repo.findOneBy.mockResolvedValue(demoRow({ status: 'PARSED' }));
      const result = await makeService().get(user, DEMO_ID);
      expect(result.queuePosition).toBeUndefined();
      expect(result.estimatedSecondsLeft).toBeUndefined();
      expect(repo.query).not.toHaveBeenCalled();
    });

    it('a QUEUED demo gets its position and an estimate split over the parser pods', async () => {
      repo.findOneBy.mockResolvedValue(queued());
      const result = await makeService().get(user, DEMO_ID);

      // ahead: 2 × 2 s + 200 MiB × 20 ms = 8 s, over 2 pods = 4 s; own: 2 s + 100 MiB × 20 ms = 4 s
      expect(result.queuePosition).toBe(2);
      expect(result.estimatedSecondsLeft).toBe(8);
      expect(channel.checkQueue).toHaveBeenCalledWith(PARSER_QUEUE);
      expect(channel.close).toHaveBeenCalled();
    });

    it('reuses the pod count for a few seconds (one channel for several polls)', async () => {
      repo.findOneBy.mockResolvedValue(queued());
      const service = makeService();
      await service.get(user, DEMO_ID);
      await service.get(user, DEMO_ID);
      expect(amqp.connection?.createChannel).toHaveBeenCalledTimes(1);
    });

    it('no RabbitMQ connection (reconnecting) → still answers, with 1 pod', async () => {
      repo.findOneBy.mockResolvedValue(queued());
      amqp.connection = undefined;
      const result = await makeService().get(user, DEMO_ID);
      expect(result.estimatedSecondsLeft).toBe(12); // 8 s ahead on 1 pod + own 4 s
    });

    it('queue missing and the channel already closed → still answers, with 1 pod', async () => {
      repo.findOneBy.mockResolvedValue(queued());
      channel.checkQueue.mockRejectedValue(new Error('NOT_FOUND - no queue'));
      channel.close.mockRejectedValue(new Error('Channel closed'));
      const result = await makeService().get(user, DEMO_ID);
      expect(result.estimatedSecondsLeft).toBe(12);
    });

    it('0 consumers counts as 1 pod', async () => {
      repo.findOneBy.mockResolvedValue(queued());
      channel.checkQueue.mockResolvedValue({ consumerCount: 0 });
      expect((await makeService().get(user, DEMO_ID)).estimatedSecondsLeft).toBe(12);
    });
  });

  describe('complete', () => {
    /** The conditional updates win by default; the reload after it shows the new state. */
    function winUpdates() {
      answerQueries([
        [/SET status = 'QUEUED'/, [[changed('QUEUED')], 1]],
        [/SET status = 'FAILED'/, [[changed('FAILED', 'INVALID_FILE')], 1]],
      ]);
    }

    it('not PENDING any more → returns the current state, no storage call, nothing published', async () => {
      repo.findOneBy.mockResolvedValue(demoRow({ status: 'QUEUED' }));
      const result = await makeService().complete(user, DEMO_ID);
      expect(result.status).toBe('QUEUED');
      expect(storage.getObjectSize).not.toHaveBeenCalled();
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('409 when the file is not in storage yet, status unchanged', async () => {
      repo.findOneBy.mockResolvedValue(demoRow());
      storage.getObjectSize.mockResolvedValue(null);
      await expect(makeService().complete(user, DEMO_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(repo.query).not.toHaveBeenCalled();
    });

    it('404 for another user\'s demo', async () => {
      repo.findOneBy.mockResolvedValue(null);
      await expect(makeService().complete(user, DEMO_ID)).rejects.toBeInstanceOf(NotFoundException);
      expect(storage.getObjectSize).not.toHaveBeenCalled();
    });

    it('valid file → QUEUED, demo.uploaded (persistent), published_at, then demo.status_changed', async () => {
      repo.findOneBy.mockResolvedValueOnce(demoRow()).mockResolvedValueOnce(demoRow({ status: 'QUEUED' }));
      winUpdates();

      const result = await makeService().complete(user, DEMO_ID);

      expect(result.status).toBe('QUEUED');
      expect(storage.readFirstBytes).toHaveBeenCalledWith(KEY, 256 * 1024);
      expect(repo.query.mock.calls[0][0]).toMatch(/SET status = 'QUEUED'.*WHERE id = \$1 AND status = 'PENDING'/s);
      expect(publishedKeys()).toEqual([Events.DemoUploaded, Events.DemoStatusChanged]);
      expect(amqp.publish).toHaveBeenCalledWith(
        EXCHANGE,
        Events.DemoUploaded,
        expect.objectContaining({ demoId: DEMO_ID, steam64Id: STEAM64_ID, objectKey: KEY, sizeBytes: 100 * MB }),
        { persistent: true, timeout: 5000 },
      );
      expect(publishedEvent(Events.DemoStatusChanged)).toEqual(
        expect.objectContaining({ demoId: DEMO_ID, steam64Id: STEAM64_ID, status: 'QUEUED', failReason: null }),
      );
      expect(repo.query.mock.calls[1][0]).toMatch(/SET published_at = now\(\) WHERE id = \$1 AND published_at IS NULL/);
      expect(storage.delete).not.toHaveBeenCalled();
    });

    it('demo.uploaded carries playedAt when it is known and leaves the field out when it is not', async () => {
      const playedAt = new Date('2026-12-20T19:30:00.000Z');
      repo.findOneBy.mockResolvedValue(demoRow());
      answerQueries([[/SET status = 'QUEUED'/, [[{ ...changed('QUEUED'), playedAt }], 1]]]);
      await makeService().complete(user, DEMO_ID);
      expect(publishedEvent(Events.DemoUploaded)).toEqual(expect.objectContaining({ playedAt: playedAt.toISOString() }));

      amqp.publish.mockClear();
      winUpdates();
      await makeService().complete(user, DEMO_ID);
      expect(publishedEvent(Events.DemoUploaded)).not.toHaveProperty('playedAt');
    });

    it('a Zstandard-compressed demo is accepted too', async () => {
      repo.findOneBy.mockResolvedValue(demoRow());
      storage.readFirstBytes.mockResolvedValue(zstdCompressSync(HEADER));
      winUpdates();
      await makeService().complete(user, DEMO_ID);
      expect(publishedKeys()).toContain(Events.DemoUploaded);
    });

    it('every publish has a timeout, so /complete cannot hang while RabbitMQ is down', async () => {
      repo.findOneBy.mockResolvedValue(demoRow());
      winUpdates();
      await makeService().complete(user, DEMO_ID);
      expect(amqp.publish.mock.calls.map((call) => call[3])).toEqual([
        { persistent: true, timeout: 5000 },
        { persistent: true, timeout: 5000 },
      ]);
    });

    it('wrong size → FAILED/INVALID_FILE without reading the header; file deleted after the update', async () => {
      repo.findOneBy.mockResolvedValueOnce(demoRow()).mockResolvedValueOnce(demoRow({ status: 'FAILED', failReason: 'INVALID_FILE' }));
      storage.getObjectSize.mockResolvedValue(100 * MB - 1);
      winUpdates();

      const result = await makeService().complete(user, DEMO_ID);

      expect(result).toEqual(expect.objectContaining({ status: 'FAILED', failReason: 'INVALID_FILE' }));
      expect(storage.readFirstBytes).not.toHaveBeenCalled();
      expect(storage.delete).toHaveBeenCalledWith(KEY);
      expect(repo.query.mock.invocationCallOrder[0]).toBeLessThan(storage.delete.mock.invocationCallOrder[0]);
      expect(publishedKeys()).toEqual([Events.DemoStatusChanged]);
      expect(publishedEvent(Events.DemoStatusChanged)).toEqual(expect.objectContaining({ status: 'FAILED', failReason: 'INVALID_FILE' }));
    });

    it('not a CS2 demo (bad header) → FAILED/INVALID_FILE, nothing sent to the parser', async () => {
      repo.findOneBy.mockResolvedValue(demoRow());
      storage.readFirstBytes.mockResolvedValue(Buffer.from('HL2DEMO\0', 'latin1'));
      winUpdates();

      await makeService().complete(user, DEMO_ID);

      expect(repo.query.mock.calls[0][0]).toMatch(/fail_reason = 'INVALID_FILE'/);
      expect(publishedKeys()).not.toContain(Events.DemoUploaded);
      expect(storage.delete).toHaveBeenCalledWith(KEY);
    });

    it.each([
      ['valid file', HEADER],
      ['invalid file', Buffer.from('nope0000')],
    ])('%s, but another request changed the row first → current state, nothing published or deleted', async (_, header) => {
      repo.findOneBy.mockResolvedValueOnce(demoRow()).mockResolvedValueOnce(demoRow({ status: 'QUEUED' }));
      storage.readFirstBytes.mockResolvedValue(header);
      repo.query.mockResolvedValue([[], 0]); // the conditional UPDATE matched no row

      const result = await makeService().complete(user, DEMO_ID);

      expect(result.status).toBe('QUEUED');
      expect(amqp.publish).not.toHaveBeenCalled();
      expect(storage.delete).not.toHaveBeenCalled();
      expect(repo.query).toHaveBeenCalledTimes(1); // no published_at update either
    });

    it('demo.uploaded publish fails → still 200/QUEUED, published_at left NULL for the cleanup job', async () => {
      repo.findOneBy.mockResolvedValueOnce(demoRow()).mockResolvedValueOnce(demoRow({ status: 'QUEUED' }));
      winUpdates();
      amqp.publish.mockImplementation(async (_exchange: string, key: string) => {
        if (key === Events.DemoUploaded) throw new Error('channel closed');
        return true;
      });

      await expect(makeService().complete(user, DEMO_ID)).resolves.toEqual(expect.objectContaining({ status: 'QUEUED' }));
      expect(repo.query.mock.calls.some((call) => /published_at = now\(\)/.test(call[0] as string))).toBe(false);
    });

    it('demo.status_changed publish fails → only logged, the request still succeeds', async () => {
      repo.findOneBy.mockResolvedValueOnce(demoRow()).mockResolvedValueOnce(demoRow({ status: 'QUEUED' }));
      winUpdates();
      amqp.publish.mockImplementation(async (_exchange: string, key: string) => {
        if (key === Events.DemoStatusChanged) throw new Error('channel closed');
        return true;
      });
      await expect(makeService().complete(user, DEMO_ID)).resolves.toEqual(expect.objectContaining({ status: 'QUEUED' }));
    });
  });

  describe('parser events', () => {
    it('markProcessing: QUEUED → PROCESSING with the start time, then demo.status_changed', async () => {
      answerQueries([[/SET status = 'PROCESSING'/, [[changed('PROCESSING')], 1]]]);
      const startedAt = new Date('2026-12-21T10:05:00Z');

      await expect(makeService().markProcessing(DEMO_ID, startedAt)).resolves.toBe(true);
      expect(repo.query.mock.calls[0][0]).toMatch(/WHERE id = \$1 AND status = 'QUEUED'/);
      expect(repo.query.mock.calls[0][1]).toEqual([DEMO_ID, startedAt]);
      expect(publishedEvent(Events.DemoStatusChanged)).toEqual(expect.objectContaining({ status: 'PROCESSING' }));
    });

    it('markProcessing late or duplicate (no row) → nothing published', async () => {
      await expect(makeService().markProcessing(DEMO_ID, new Date())).resolves.toBe(false);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('markParsed: QUEUED/PROCESSING → PARSED with job_ms, file deleted, demo.status_changed', async () => {
      answerQueries([[/SET status = 'PARSED'/, [[changed('PARSED')], 1]]]);

      await expect(makeService().markParsed(DEMO_ID, 4200)).resolves.toBe(true);
      expect(repo.query.mock.calls[0][0]).toMatch(/status IN \('QUEUED','PROCESSING'\)/);
      expect(repo.query.mock.calls[0][1]).toEqual([DEMO_ID, 4200]);
      expect(storage.delete).toHaveBeenCalledWith(KEY);
      expect(publishedEvent(Events.DemoStatusChanged)).toEqual(expect.objectContaining({ status: 'PARSED' }));
    });

    it('markParsed duplicate (already PARSED) → no delete, nothing published', async () => {
      await expect(makeService().markParsed(DEMO_ID, 4200)).resolves.toBe(false);
      expect(storage.delete).not.toHaveBeenCalled();
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('markFailed: stores the reason code, deletes the file, publishes the reason', async () => {
      answerQueries([[/SET status = 'FAILED'/, [[changed('FAILED', 'PLAYER_NOT_IN_DEMO')], 1]]]);

      await expect(makeService().markFailed(DEMO_ID, 'PLAYER_NOT_IN_DEMO', 900)).resolves.toBe(true);
      expect(repo.query.mock.calls[0][1]).toEqual([DEMO_ID, 'PLAYER_NOT_IN_DEMO', 900]);
      expect(storage.delete).toHaveBeenCalledWith(KEY);
      expect(publishedEvent(Events.DemoStatusChanged)).toEqual(
        expect.objectContaining({ status: 'FAILED', failReason: 'PLAYER_NOT_IN_DEMO' }),
      );
    });

    it('a failed file delete is logged, the status change still counts', async () => {
      answerQueries([[/SET status = 'PARSED'/, [[changed('PARSED')], 1]]]);
      storage.delete.mockRejectedValue(new Error('timeout'));
      await expect(makeService().markParsed(DEMO_ID, 4200)).resolves.toBe(true);
      expect(publishedKeys()).toEqual([Events.DemoStatusChanged]);
    });

    it("deletePlayer: deletes the player's rows and every file under their folder, no event", async () => {
      answerQueries([[/DELETE FROM demo_uploads WHERE steam64_id/, [[{ id: DEMO_ID }], 1]]]);

      await expect(makeService().deletePlayer(STEAM64_ID)).resolves.toBe(1);
      expect(repo.query.mock.calls[0][1]).toEqual([STEAM64_ID]);
      expect(storage.deleteAllWithPrefix).toHaveBeenCalledWith(`${STEAM64_ID}/`);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('deletePlayer storage error → throws (so the message is dead-lettered, not lost)', async () => {
      storage.deleteAllWithPrefix.mockRejectedValue(new Error('down'));
      await expect(makeService().deletePlayer(STEAM64_ID)).rejects.toThrow('down');
    });
  });

  describe('cleanup steps', () => {
    it('resendUnpublished: publishes demo.uploaded again and records published_at', async () => {
      answerQueries([[/published_at IS NULL AND queued_at/, [changed('QUEUED')]]]);

      await expect(makeService().resendUnpublished()).resolves.toBe(1);
      expect(publishedKeys()).toEqual([Events.DemoUploaded]);
      expect(publishedEvent(Events.DemoUploaded)).toEqual(expect.objectContaining({ demoId: DEMO_ID, sizeBytes: 100 * MB }));
      expect(repo.query.mock.calls[1][0]).toMatch(/SET published_at = now\(\)/);
    });

    it('removeAbandoned: deletes PENDING rows older than link lifetime + 15 min, then their files; no event', async () => {
      answerQueries([[/status = 'PENDING' AND created_at/, [[changed('PENDING')], 1]]]);

      await expect(makeService().removeAbandoned()).resolves.toBe(1);
      expect(repo.query.mock.calls[0][1]).toEqual([30 * 60]);
      expect(storage.delete).toHaveBeenCalledWith(KEY);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('failStuck: QUEUED/PROCESSING older than 120 min (default) → FAILED/PARSER_ERROR, file deleted, event', async () => {
      answerQueries([[/fail_reason = 'PARSER_ERROR'/, [[changed('FAILED', 'PARSER_ERROR')], 1]]]);

      await expect(makeService().failStuck()).resolves.toBe(1);
      expect(repo.query.mock.calls[0][1]).toEqual([120 * 60]);
      expect(storage.delete).toHaveBeenCalledWith(KEY);
      expect(publishedEvent(Events.DemoStatusChanged)).toEqual(
        expect.objectContaining({ status: 'FAILED', failReason: 'PARSER_ERROR' }),
      );
    });

    it('failStuck uses DEMO_STUCK_AFTER_MINUTES', async () => {
      settings.DEMO_STUCK_AFTER_MINUTES = '30';
      await makeService().failStuck();
      expect(repo.query.mock.calls[0][1]).toEqual([30 * 60]);
    });

    it('removeExpired: deletes rows older than 90 days and any file left; no event', async () => {
      answerQueries([[/created_at < now\(\)/, [[changed('PARSED')], 1]]]);

      await expect(makeService().removeExpired()).resolves.toBe(1);
      expect(repo.query.mock.calls[0][1]).toEqual([90 * 24 * 60 * 60]);
      expect(storage.delete).toHaveBeenCalledWith(KEY);
      expect(amqp.publish).not.toHaveBeenCalled();
    });
  });
});
