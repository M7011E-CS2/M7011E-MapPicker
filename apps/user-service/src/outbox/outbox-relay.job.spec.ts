import type { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Logger } from '@nestjs/common';
import { type DataSource, IsNull, LessThan } from 'typeorm';
import { OutboxEvent } from './outbox-event.entity.js';
import { OutboxRelayJob, RELAY_BATCH, RELAY_LOCK_KEY } from './outbox-relay.job.js';

const NOW = new Date('2026-12-30T12:00:00.000Z');

describe('OutboxRelayJob', () => {
  const manager = { find: vi.fn(), update: vi.fn(), delete: vi.fn() };
  const runner = { connect: vi.fn(), query: vi.fn(), release: vi.fn(), manager };
  const amqp = { publish: vi.fn() };
  let job: OutboxRelayJob;

  const row = (id: string, routingKey = 'player.linked') => ({ id, routingKey, payload: { eventId: id, steam64Id: 'secret' } });
  const publishedIds = () => amqp.publish.mock.calls.map((call) => call[2].eventId);
  const markedIds = () => manager.update.mock.calls.map((call) => call[1].id);

  function lockResult(locked: boolean) {
    runner.query.mockImplementation(async (sql: string) => (sql.includes('pg_try_advisory_lock') ? [{ locked }] : [{}]));
  }

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: NOW });
    lockResult(true);
    manager.find.mockResolvedValue([]);
    amqp.publish.mockResolvedValue(true);
    job = new OutboxRelayJob(
      { createQueryRunner: () => runner } as unknown as DataSource,
      amqp as unknown as AmqpConnection,
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('publishes unpublished events by seq, marking each one only after it was sent', async () => {
    manager.find.mockResolvedValue([row('e1', 'player.unlinked'), row('e2')]);
    await job.runOnce();

    expect(manager.find).toHaveBeenCalledWith(OutboxEvent, {
      where: { publishedAt: IsNull() },
      order: { seq: 'ASC' },
      take: RELAY_BATCH,
    });
    expect(amqp.publish.mock.calls[0]).toEqual([
      'mappick.events',
      'player.unlinked',
      { eventId: 'e1', steam64Id: 'secret' },
      { persistent: true, timeout: 5000 },
    ]);
    expect(manager.update.mock.calls).toEqual([
      [OutboxEvent, { id: 'e1' }, { publishedAt: NOW }],
      [OutboxEvent, { id: 'e2' }, { publishedAt: NOW }],
    ]);
    const [publish1, publish2] = amqp.publish.mock.invocationCallOrder;
    const [mark1, mark2] = manager.update.mock.invocationCallOrder;
    expect([publish1, mark1, publish2, mark2]).toEqual([publish1, mark1, publish2, mark2].sort((a, b) => a - b));
  });

  it('stops at the first failure, and logs only the event id and routing key', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    manager.find.mockResolvedValue([row('e1'), row('e2'), row('e3')]);
    amqp.publish.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('timeout'));
    await job.runOnce();

    expect(publishedIds()).toEqual(['e1', 'e2']); // e3 is not tried: it would overtake e2
    expect(markedIds()).toEqual(['e1']);
    expect(warn).toHaveBeenCalledExactlyOnceWith('Could not publish event e2 (player.linked), will retry');
    expect(runner.query.mock.calls.at(-1)).toEqual(['SELECT pg_advisory_unlock($1)', [RELAY_LOCK_KEY]]);
    expect(runner.release).toHaveBeenCalled();
  });

  it('another pod holds the lock → does nothing this round', async () => {
    lockResult(false);
    await job.runOnce();

    expect(manager.find).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
    expect(runner.query).toHaveBeenCalledTimes(1); // no unlock: we never had it
    expect(runner.release).toHaveBeenCalled();
  });

  it('removes rows published more than 7 days ago, also when RabbitMQ is down', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    manager.find.mockResolvedValue([row('e1')]);
    amqp.publish.mockRejectedValue(new Error('timeout'));
    await job.runOnce();

    expect(manager.delete).toHaveBeenCalledWith(OutboxEvent, {
      publishedAt: LessThan(new Date('2026-12-23T12:00:00.000Z')),
    });
  });

  it('database down → logged, never throws, and the next run works', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    runner.connect.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(job.runOnce()).resolves.toBeUndefined();
    expect(runner.release).toHaveBeenCalled();

    await job.runOnce();
    expect(manager.find).toHaveBeenCalledTimes(1);
  });

  it('runs every 2 seconds, never two runs at once', async () => {
    let finish: () => void = () => undefined;
    amqp.publish.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    manager.find.mockResolvedValueOnce([row('e1')]);
    job.onModuleInit();

    await vi.advanceTimersByTimeAsync(6_000); // three ticks, the first run is still publishing
    expect(runner.connect).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(runner.connect).toHaveBeenCalledTimes(2);
    await job.onModuleDestroy();
  });

  it('shutdown → finishes and marks the current event, then stops', async () => {
    let finish: () => void = () => undefined;
    amqp.publish.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    manager.find.mockResolvedValue([row('e1'), row('e2')]);
    job.onModuleInit();
    await vi.advanceTimersByTimeAsync(2_000);

    const stopped = job.onModuleDestroy();
    finish();
    await stopped;
    expect(publishedIds()).toEqual(['e1']);
    expect(markedIds()).toEqual(['e1']);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(runner.connect).toHaveBeenCalledTimes(1);
  });
});
