import { Nack } from '@golevelup/nestjs-rabbitmq';
import type { DemoFailedEvent, DemoParsedEvent, DemoProcessingEvent, PlayerUnlinkedEvent } from 'contracts';
import type { DemosService } from '../demos/demos.service.js';
import { DemoFailedListener } from './demo-failed.listener.js';
import { DemoParsedListener } from './demo-parsed.listener.js';
import { DemoProcessingListener } from './demo-processing.listener.js';
import { PlayerUnlinkedListener } from './player-unlinked.listener.js';

const STEAM64_ID = '76561198034202275';
const DEMO_ID = '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a';
const envelope = { eventId: 'evt-1', occurredAt: '2026-12-21T10:05:00.000Z' };

const processing: DemoProcessingEvent = { ...envelope, demoId: DEMO_ID };
/** Only the fields demo-service reads; the stats fields are stats-service's business. */
const parsed: Pick<DemoParsedEvent, 'eventId' | 'occurredAt' | 'demoId' | 'steam64Id' | 'jobMs'> = {
  ...envelope,
  demoId: DEMO_ID,
  steam64Id: STEAM64_ID,
  jobMs: 4200,
};
const failed: DemoFailedEvent = { ...envelope, demoId: DEMO_ID, steam64Id: STEAM64_ID, jobMs: 900, reason: 'PLAYER_NOT_IN_DEMO' };
const unlinked: PlayerUnlinkedEvent = { ...envelope, steam64Id: STEAM64_ID };

/** Expect "send to the dead-letter queue, don't retry" and no service call. */
function expectDeadLettered(result: unknown, serviceCall: ReturnType<typeof vi.fn>) {
  expect(result).toBeInstanceOf(Nack);
  expect((result as Nack).requeue).toBe(false);
  expect(serviceCall).not.toHaveBeenCalled();
}

describe('event listeners', () => {
  let demos: {
    markProcessing: ReturnType<typeof vi.fn>;
    markParsed: ReturnType<typeof vi.fn>;
    markFailed: ReturnType<typeof vi.fn>;
    deletePlayer: ReturnType<typeof vi.fn>;
  };
  const service = () => demos as unknown as DemosService;

  beforeEach(() => {
    demos = {
      markProcessing: vi.fn().mockResolvedValue(true),
      markParsed: vi.fn().mockResolvedValue(true),
      markFailed: vi.fn().mockResolvedValue(true),
      deletePlayer: vi.fn().mockResolvedValue(2),
    };
  });

  describe('DemoProcessingListener', () => {
    const listener = () => new DemoProcessingListener(service());

    it('marks the demo PROCESSING with occurredAt as the start time, then acks', async () => {
      await expect(listener().handle(processing)).resolves.toBeUndefined();
      expect(demos.markProcessing).toHaveBeenCalledWith(DEMO_ID, new Date('2026-12-21T10:05:00.000Z'));
    });

    it('acks a late or duplicate event that changed nothing', async () => {
      demos.markProcessing.mockResolvedValue(false);
      await expect(listener().handle(processing)).resolves.toBeUndefined();
    });

    it.each([
      ['not an object', 'hello'],
      ['null', null],
      ['demoId missing', { ...processing, demoId: undefined }],
      ['demoId not a UUID', { ...processing, demoId: 'abc' }],
      ['occurredAt missing (it is the start time)', { ...processing, occurredAt: undefined }],
      ['occurredAt not a date', { ...processing, occurredAt: 'soon' }],
    ])('invalid message (%s) → dead-letter', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), demos.markProcessing);
    });

    it('database error → throws so the message goes to the dead-letter queue', async () => {
      demos.markProcessing.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(processing)).rejects.toThrow('connection refused');
    });
  });

  describe('DemoParsedListener', () => {
    const listener = () => new DemoParsedListener(service());

    it('marks the demo PARSED with jobMs, then acks', async () => {
      await expect(listener().handle(parsed)).resolves.toBeUndefined();
      expect(demos.markParsed).toHaveBeenCalledWith(DEMO_ID, 4200);
    });

    it('accepts extra (stats) fields added to the event later', async () => {
      await expect(listener().handle({ ...parsed, kills: 24, mapName: 'de_inferno' })).resolves.toBeUndefined();
    });

    it('acks a duplicate that changed nothing', async () => {
      demos.markParsed.mockResolvedValue(false);
      await expect(listener().handle(parsed)).resolves.toBeUndefined();
    });

    it.each([
      ['demoId not a UUID', { ...parsed, demoId: '1' }],
      ['steam64Id missing', { ...parsed, steam64Id: undefined }],
      ['steam64Id as a number', { ...parsed, steam64Id: Number(STEAM64_ID) }],
      ['jobMs missing', { ...parsed, jobMs: undefined }],
      ['jobMs negative', { ...parsed, jobMs: -1 }],
      ['jobMs not whole', { ...parsed, jobMs: 1.5 }],
      ['jobMs too large for the column', { ...parsed, jobMs: 2_147_483_648 }],
    ])('invalid message (%s) → dead-letter', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), demos.markParsed);
    });

    it('database error → throws', async () => {
      demos.markParsed.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(parsed)).rejects.toThrow('connection refused');
    });
  });

  describe('DemoFailedListener', () => {
    const listener = () => new DemoFailedListener(service());

    it.each(['INVALID_FILE', 'INCOMPLETE', 'PLAYER_NOT_IN_DEMO', 'PARSER_ERROR'] as const)(
      'stores reason %s with jobMs, then acks',
      async (reason) => {
        await expect(listener().handle({ ...failed, reason })).resolves.toBeUndefined();
        expect(demos.markFailed).toHaveBeenCalledWith(DEMO_ID, reason, 900);
      },
    );

    it.each([
      ['unknown reason code', { ...failed, reason: 'OUT_OF_MEMORY' }],
      ['raw error text as reason', { ...failed, reason: 'Error: ENOENT /tmp/x.dem' }],
      ['reason missing', { ...failed, reason: undefined }],
      ['jobMs missing', { ...failed, jobMs: undefined }],
      ['demoId missing', { ...failed, demoId: undefined }],
    ])('invalid message (%s) → dead-letter', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), demos.markFailed);
    });

    it('database error → throws', async () => {
      demos.markFailed.mockRejectedValue(new Error('connection refused'));
      await expect(listener().handle(failed)).rejects.toThrow('connection refused');
    });
  });

  describe('PlayerUnlinkedListener', () => {
    const listener = () => new PlayerUnlinkedListener(service());

    it("deletes the player's demos and acks", async () => {
      await expect(listener().handle(unlinked)).resolves.toBeUndefined();
      expect(demos.deletePlayer).toHaveBeenCalledWith(STEAM64_ID);
    });

    it.each([
      ['not an object', 'hello'],
      ['steam64Id missing', { ...unlinked, steam64Id: undefined }],
      ['a user id instead of a Steam64 ID', { ...unlinked, steam64Id: 'b6f1c7e2-0000-4000-8000-000000000001' }],
    ])('invalid message (%s) → dead-letter, nothing deleted', async (_, bad) => {
      expectDeadLettered(await listener().handle(bad), demos.deletePlayer);
    });

    it('storage or database error → throws so the deletion is not lost', async () => {
      demos.deletePlayer.mockRejectedValue(new Error('down'));
      await expect(listener().handle(unlinked)).rejects.toThrow('down');
    });
  });
});
