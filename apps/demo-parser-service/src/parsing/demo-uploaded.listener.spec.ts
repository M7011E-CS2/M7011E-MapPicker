import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { type AmqpConnection, Nack } from '@golevelup/nestjs-rabbitmq';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { type DemoPlayerStats, type DemoUploadedEvent, EXCHANGE, Events } from 'contracts';
import type { StorageService } from '../storage/storage.service.js';
import { DemoJobService } from './demo-job.service.js';
import type { ParseResult } from './demo-reader.js';
import { DemoUploadedListener } from './demo-uploaded.listener.js';
import type { ParseRunner } from './parse-runner.js';

const STEAM64_ID = '76561198034202275';
const DEMO_ID = '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a';
const KEY = `${STEAM64_ID}/${DEMO_ID}.dem`;

const event: DemoUploadedEvent = {
  eventId: 'evt-1',
  occurredAt: '2026-12-21T10:05:00.000Z',
  demoId: DEMO_ID,
  steam64Id: STEAM64_ID,
  objectKey: KEY,
  sizeBytes: 5000,
};
const players = [{ steam64Id: STEAM64_ID } as DemoPlayerStats];
const parsed: ParseResult = { ok: true, matchKey: 'a'.repeat(64), mapName: 'de_nuke', dataSource: 'faceit', players };

function demoBytes(header = 'PBDEMS2\0', summaryAt = 4000): Buffer {
  const file = Buffer.alloc(5000);
  file.write(header, 'latin1');
  file.writeInt32LE(summaryAt, 8);
  return file;
}

/** Listener and job together; storage, RabbitMQ and the child process are faked, the files are real. */
describe('demo.uploaded', () => {
  let tmp: string;
  let file: Buffer | null;
  let storage: { download: ReturnType<typeof vi.fn>; exists: ReturnType<typeof vi.fn> };
  let runner: { parse: ReturnType<typeof vi.fn> };
  let amqp: { publish: ReturnType<typeof vi.fn> };
  let logged: string[];

  const handle = (message: unknown = event) => {
    const settings: Record<string, string> = { TMP_DIR: tmp, MAX_UNPACKED_BYTES: '10000' };
    const config = { get: (key: string) => settings[key] } as unknown as ConfigService;
    const job = new DemoJobService(
      storage as unknown as StorageService,
      runner as unknown as ParseRunner,
      amqp as unknown as AmqpConnection,
      config,
    );
    return new DemoUploadedListener(job).handle(message);
  };
  const publishedKeys = () => amqp.publish.mock.calls.map((call) => call[1] as string);

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'demo-job-spec-'));
    file = demoBytes();
    storage = {
      download: vi.fn(async (_key: string, path: string) => {
        if (!file) return false;
        await writeFile(path, file);
        return true;
      }),
      exists: vi.fn().mockResolvedValue(true),
    };
    runner = { parse: vi.fn().mockResolvedValue(parsed) };
    amqp = { publish: vi.fn().mockResolvedValue(true) };
    logged = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((message: unknown) => void logged.push(String(message)));
    }
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    // Whatever happened: no demo stays on the disk, and no Steam64 ID or object key in the log.
    expect(await readdir(tmp)).toEqual([]);
    expect(logged.join('\n')).not.toMatch(/7656119/);
    await rm(tmp, { recursive: true });
  });

  it('plain demo → demo.processing, then demo.parsed with the stats', async () => {
    await expect(handle()).resolves.toBeUndefined();

    expect(storage.download).toHaveBeenCalledWith(KEY, expect.any(String));
    expect(runner.parse).toHaveBeenCalledWith(expect.stringContaining(tmp), STEAM64_ID);
    expect(amqp.publish.mock.calls).toEqual([
      [EXCHANGE, Events.DemoProcessing, expect.objectContaining({ demoId: DEMO_ID }), { persistent: true, timeout: 5000 }],
      [
        EXCHANGE,
        Events.DemoParsed,
        {
          eventId: expect.any(String),
          occurredAt: expect.any(String),
          demoId: DEMO_ID,
          steam64Id: STEAM64_ID,
          jobMs: expect.any(Number),
          matchKey: 'a'.repeat(64),
          playedAt: event.occurredAt, // no playedAt in the event
          mapName: 'de_nuke',
          dataSource: 'faceit',
          players,
        },
        { persistent: true, timeout: 5000 },
      ],
    ]);
  });

  it('uses playedAt from the event when it has one', async () => {
    await handle({ ...event, playedAt: '2026-12-20T19:30:00.000Z' });
    expect(amqp.publish.mock.calls[1][2].playedAt).toBe('2026-12-20T19:30:00.000Z');
  });

  it('Zstandard demo → unpacked before parsing', async () => {
    file = zstdCompressSync(demoBytes());
    await handle();
    expect(runner.parse).toHaveBeenCalledWith(expect.stringMatching(/unpacked$/), STEAM64_ID);
    expect(publishedKeys()).toEqual([Events.DemoProcessing, Events.DemoParsed]);
  });

  it.each<[string, Buffer, string]>([
    ['not a demo', demoBytes('HL2DEMO\0'), 'INVALID_FILE'],
    ['a Zstandard file that is not a demo', zstdCompressSync(Buffer.from('hello')), 'INVALID_FILE'],
    ['damaged Zstandard data', Buffer.concat([Buffer.from([0x28, 0xb5, 0x2f, 0xfd]), Buffer.alloc(99, 0xff)]), 'INVALID_FILE'],
    ['unpacks to more than MAX_UNPACKED_BYTES', zstdCompressSync(Buffer.alloc(10_001)), 'INVALID_FILE'],
    ['cut off', demoBytes('PBDEMS2\0', 6000), 'INCOMPLETE'],
  ])('%s → demo.failed, ack, never parsed', async (_, bytes, reason) => {
    file = bytes;
    await expect(handle()).resolves.toBeUndefined();
    expect(runner.parse).not.toHaveBeenCalled();
    expect(publishedKeys()).toEqual([Events.DemoProcessing, Events.DemoFailed]);
    expect(amqp.publish.mock.calls[1][2]).toEqual({
      eventId: expect.any(String),
      occurredAt: expect.any(String),
      demoId: DEMO_ID,
      steam64Id: STEAM64_ID,
      jobMs: expect.any(Number),
      reason,
    });
  });

  it.each(['INCOMPLETE', 'PLAYER_NOT_IN_DEMO', 'PARSER_ERROR'] as const)('the parser answers %s → demo.failed, ack', async (reason) => {
    runner.parse.mockResolvedValue({ ok: false, reason });
    await expect(handle()).resolves.toBeUndefined();
    expect(amqp.publish.mock.calls[1]).toEqual([
      EXCHANGE,
      Events.DemoFailed,
      expect.objectContaining({ reason }),
      { persistent: true, timeout: 5000 },
    ]);
  });

  it('file already gone → ack, no result published', async () => {
    file = null;
    await expect(handle()).resolves.toBeUndefined();
    expect(publishedKeys()).toEqual([Events.DemoProcessing]);
  });

  it('file deleted while parsing (player unlinked) → ack, no result published', async () => {
    storage.exists.mockResolvedValue(false);
    await expect(handle()).resolves.toBeUndefined();
    expect(publishedKeys()).toEqual([Events.DemoProcessing]);
  });

  it.each([
    ['download fails', () => storage.download.mockRejectedValue(new Error(`timeout on ${KEY}`))],
    ['HEAD fails', () => storage.exists.mockRejectedValue(new Error('down'))],
    ['RabbitMQ down at the start', () => amqp.publish.mockRejectedValue(new Error('timeout'))],
    ['RabbitMQ down at the end', () => amqp.publish.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('timeout'))],
  ])('%s → throws, so the message is delivered again', async (_, breakIt) => {
    breakIt();
    // Nest logs the thrown error, so it must not be the original one (its text can hold the object key).
    await expect(handle()).rejects.toThrow(/^demo\.uploaded not handled$/);
    expect(publishedKeys()).not.toContain(Events.DemoFailed);
  });

  it.each([
    ['null', null],
    ['not an object', 'hello'],
    ['demoId not a UUID', { ...event, demoId: 'abc' }],
    ['steam64Id invalid', { ...event, steam64Id: '123' }],
    ["another player's object key", { ...event, objectKey: `76561198000000001/${DEMO_ID}.dem` }],
    ['a path trick in the object key', { ...event, objectKey: `../${KEY}` }],
    ['occurredAt missing', { ...event, occurredAt: undefined }],
    ['playedAt not a date', { ...event, playedAt: 'yesterday' }],
  ])('invalid message (%s) → dead-letter, nothing done', async (_, bad) => {
    const result = await handle(bad);
    expect(result).toBeInstanceOf(Nack);
    expect((result as Nack).requeue).toBe(false);
    expect(amqp.publish).not.toHaveBeenCalled();
    expect(storage.download).not.toHaveBeenCalled();
  });
});
