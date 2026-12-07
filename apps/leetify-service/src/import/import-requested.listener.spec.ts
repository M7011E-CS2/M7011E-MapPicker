import { AmqpConnection, Nack } from '@golevelup/nestjs-rabbitmq';
import { EXCHANGE, Events, type ImportRequestedEvent } from 'contracts';
import { LeetifyNotFoundError, LeetifyUnavailableError } from '../leetify/leetify.errors.js';
import type { LeetifyService } from '../leetify/leetify.service.js';
import { ImportRequestedListener } from './import-requested.listener.js';

const event: ImportRequestedEvent = {
  eventId: 'evt-1',
  occurredAt: '2026-12-07T12:00:00.000Z',
  userId: 'b6f1c7e2-0000-4000-8000-000000000001',
  steam64Id: '76561198034202275',
};

/** Shape of a real Leetify profile (values from s1mple's profile). */
const profile = {
  steam64_id: '76561198034202275',
  name: 's1mple',
  winrate: 0.4333,
  total_matches: 3662,
  ranks: { leetify: 2.68, premier: 26235, faceit: 10, faceit_elo: 3555 },
};

describe('ImportRequestedListener', () => {
  let leetify: { getProfile: ReturnType<typeof vi.fn> };
  let amqp: { publish: ReturnType<typeof vi.fn> };
  let listener: ImportRequestedListener;

  beforeEach(() => {
    leetify = { getProfile: vi.fn() };
    amqp = { publish: vi.fn().mockResolvedValue(true) };
    listener = new ImportRequestedListener(
      leetify as unknown as LeetifyService,
      amqp as unknown as AmqpConnection,
    );
  });

  it('fetches the profile and publishes profile.imported (persistent)', async () => {
    leetify.getProfile.mockResolvedValue(profile);

    await expect(listener.handle(event)).resolves.toBeUndefined(); // undefined = ack

    expect(leetify.getProfile).toHaveBeenCalledWith(event.steam64Id);
    expect(amqp.publish).toHaveBeenCalledWith(
      EXCHANGE,
      Events.ProfileImported,
      expect.objectContaining({
        userId: event.userId,
        winrate: 0.4333,
        totalMatches: 3662,
        ranks: { premier: 26235, faceit: 10, faceitElo: 3555, leetify: 2.68 },
      }),
      { persistent: true },
    );
  });

  it('publishes a new eventId and does not leak the Steam ID or name', async () => {
    leetify.getProfile.mockResolvedValue(profile);

    await listener.handle(event);

    const published = amqp.publish.mock.calls[0][2];
    expect(published.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(published.eventId).not.toBe(event.eventId);
    expect(JSON.stringify(published)).not.toContain(event.steam64Id);
    expect(JSON.stringify(published)).not.toContain('s1mple');
  });

  it('keeps null ranks as null (player without Premier/FACEIT)', async () => {
    leetify.getProfile.mockResolvedValue({
      ...profile,
      ranks: { leetify: 1.1, premier: null, faceit: null, faceit_elo: null },
    });

    await listener.handle(event);

    expect(amqp.publish.mock.calls[0][2].ranks).toEqual({
      premier: null,
      faceit: null,
      faceitElo: null,
      leetify: 1.1,
    });
  });

  describe('failures', () => {
    it.each([
      ['steam64Id too short', { ...event, steam64Id: '123' }],
      ['steam64Id not digits', { ...event, steam64Id: '7656119803420227x' }],
      ['steam64Id missing', { ...event, steam64Id: undefined }],
      ['userId missing', { ...event, userId: '' }],
    ])('invalid message (%s) → Nack without requeue (dead-letter), no Leetify call', async (_, bad) => {
      const result = await listener.handle(bad as unknown as ImportRequestedEvent);

      expect(result).toBeInstanceOf(Nack);
      expect((result as Nack).requeue).toBe(false);
      expect(leetify.getProfile).not.toHaveBeenCalled();
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('player not found on Leetify → ack without publishing', async () => {
      leetify.getProfile.mockRejectedValue(new LeetifyNotFoundError('/v3/profile'));

      await expect(listener.handle(event)).resolves.toBeUndefined();
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('Leetify unavailable → throws so the message is nacked to the dead-letter queue', async () => {
      leetify.getProfile.mockRejectedValue(new LeetifyUnavailableError('429 after 3 attempts'));

      await expect(listener.handle(event)).rejects.toBeInstanceOf(LeetifyUnavailableError);
      expect(amqp.publish).not.toHaveBeenCalled();
    });

    it('publish fails → throws so the message is not acked as done', async () => {
      leetify.getProfile.mockResolvedValue(profile);
      amqp.publish.mockRejectedValue(new Error('channel closed'));

      await expect(listener.handle(event)).rejects.toThrow('channel closed');
    });
  });
});
