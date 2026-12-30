import type { EntityManager } from 'typeorm';
import { OutboxEvent } from './outbox-event.entity.js';
import { OutboxService } from './outbox.service.js';

describe('OutboxService', () => {
  const manager = { insert: vi.fn() };
  const service = new OutboxService();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00.123Z') });
  });
  afterEach(() => vi.useRealTimers());

  const add = () =>
    service.add(manager as unknown as EntityManager, 'import.requested', {
      userId: 'user-1',
      steam64Id: '76561198000000000',
    });

  it("inserts the full event with the given transaction's manager", async () => {
    await add();

    expect(manager.insert).toHaveBeenCalledTimes(1);
    const [entity, row] = manager.insert.mock.calls[0];
    expect(entity).toBe(OutboxEvent);
    expect(row).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      routingKey: 'import.requested',
      payload: {
        eventId: row.id, // the row's id IS the event id
        occurredAt: '2026-12-30T12:00:00.123Z',
        userId: 'user-1',
        steam64Id: '76561198000000000',
      },
    });
  });

  it('every event gets its own id', async () => {
    await add();
    await add();
    expect(manager.insert.mock.calls[0][1].id).not.toBe(manager.insert.mock.calls[1][1].id);
  });

  it('a failed insert → throws, so the transaction is rolled back', async () => {
    manager.insert.mockRejectedValue(new Error('connection lost'));
    await expect(add()).rejects.toThrow('connection lost');
  });
});
