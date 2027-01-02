import { Nack } from '@golevelup/nestjs-rabbitmq';
import { Logger } from '@nestjs/common';
import type { PlayerProfileUpdatedEvent, UserDeletedEvent } from 'contracts';
import type { MembersService } from '../members/members.service.js';
import { PlayerProfileUpdatedListener } from './player-profile-updated.listener.js';
import { UserDeletedListener } from './user-deleted.listener.js';

const profileEvent: PlayerProfileUpdatedEvent = {
  eventId: 'evt-1',
  occurredAt: '2027-01-02T12:00:00.000Z',
  userId: 'b6f1c7e2-0000-4000-8000-000000000001',
  steam64Id: '76561198000000001',
  displayName: 'Rasmus',
};
const deletedEvent: UserDeletedEvent = {
  eventId: 'evt-2',
  occurredAt: profileEvent.occurredAt,
  userId: profileEvent.userId,
};

describe('event listeners', () => {
  const members = { applyProfile: vi.fn(), remove: vi.fn() };
  const profiles = new PlayerProfileUpdatedListener(members as unknown as MembersService);
  const deletions = new UserDeletedListener(members as unknown as MembersService);
  let logged: string[];

  beforeEach(() => {
    vi.resetAllMocks();
    members.applyProfile.mockResolvedValue(true);
    logged = [];
    for (const level of ['log', 'warn'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((message: unknown) => void logged.push(String(message)));
    }
  });
  afterEach(() => vi.restoreAllMocks());

  /** Expect "send to the dead-letter queue, don't retry" and no database call. */
  function expectDeadLettered(result: unknown) {
    expect(result).toBeInstanceOf(Nack);
    expect((result as Nack).requeue).toBe(false);
    expect(members.applyProfile).not.toHaveBeenCalled();
    expect(members.remove).not.toHaveBeenCalled();
  }

  describe('player.profile_updated', () => {
    it.each([
      ['a profile', profileEvent],
      ['a withdrawn consent', { ...profileEvent, steam64Id: null, displayName: null }],
      ['24 characters of 2 UTF-16 units each', { ...profileEvent, displayName: '𠀀'.repeat(24) }],
    ])('handles %s and acks', async (_, event) => {
      await expect(profiles.handle(event)).resolves.toBeUndefined();
      expect(members.applyProfile).toHaveBeenCalledExactlyOnceWith(event);
    });

    it('acks an event that was skipped', async () => {
      members.applyProfile.mockResolvedValue(false);
      await expect(profiles.handle(profileEvent)).resolves.toBeUndefined();
    });

    it.each([
      ['null', null],
      ['userId not a UUID', { ...profileEvent, userId: 'user-1' }],
      ['occurredAt missing', { ...profileEvent, occurredAt: undefined }],
      ['steam64Id missing (not the same as null)', { ...profileEvent, steam64Id: undefined }],
      ['steam64Id invalid', { ...profileEvent, steam64Id: '123' }],
      ['displayName missing (not the same as null)', { ...profileEvent, displayName: undefined }],
      ['displayName empty', { ...profileEvent, displayName: '' }],
      ['displayName too long', { ...profileEvent, displayName: 'a'.repeat(25) }],
    ])('invalid (%s) → dead-letter queue', async (_, event) => {
      expectDeadLettered(await profiles.handle(event));
    });

    it('database error → throws, so the message is not lost', async () => {
      members.applyProfile.mockRejectedValue(new Error('connection lost'));
      await expect(profiles.handle(profileEvent)).rejects.toThrow('connection lost');
    });
  });

  describe('user.deleted', () => {
    it('removes the member and acks', async () => {
      await expect(deletions.handle(deletedEvent)).resolves.toBeUndefined();
      expect(members.remove).toHaveBeenCalledExactlyOnceWith(deletedEvent.userId, new Date(deletedEvent.occurredAt));
    });

    it.each([
      ['undefined', undefined],
      ['userId missing', { ...deletedEvent, userId: undefined }],
      ['occurredAt not a date', { ...deletedEvent, occurredAt: 'yesterday' }],
    ])('invalid (%s) → dead-letter queue', async (_, event) => {
      expectDeadLettered(await deletions.handle(event));
    });

    it('database error → throws, so the deletion is not lost', async () => {
      members.remove.mockRejectedValue(new Error('connection lost'));
      await expect(deletions.handle(deletedEvent)).rejects.toThrow('connection lost');
    });
  });

  it('never logs a name or a Steam64 ID, valid message or not', async () => {
    await profiles.handle(profileEvent);
    await profiles.handle({ ...profileEvent, userId: 'bad' });
    await deletions.handle(deletedEvent);
    expect(logged).toHaveLength(3);
    expect(logged.join()).not.toMatch(/Rasmus|7656119/);
  });
});
