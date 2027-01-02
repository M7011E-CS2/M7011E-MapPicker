import { Nack } from '@golevelup/nestjs-rabbitmq';
import { Logger } from '@nestjs/common';
import type { PlayerProfileUpdatedEvent, TeammatesImportedEvent, UserDeletedEvent } from 'contracts';
import type { MembersService } from '../members/members.service.js';
import type { SuggestionsService } from '../suggestions/suggestions.service.js';
import { PlayerProfileUpdatedListener } from './player-profile-updated.listener.js';
import { TeammatesImportedListener } from './teammates-imported.listener.js';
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

const teammatesEvent: TeammatesImportedEvent = {
  eventId: 'evt-3',
  occurredAt: profileEvent.occurredAt,
  userId: profileEvent.userId,
  steam64Id: '76561198000000001',
  teammates: [{ steam64Id: '76561198000000002', matches: 4 }],
};

describe('event listeners', () => {
  const members = { applyProfile: vi.fn(), remove: vi.fn() };
  const profiles = new PlayerProfileUpdatedListener(members as unknown as MembersService);
  const deletions = new UserDeletedListener(members as unknown as MembersService);
  const suggestions = { replaceTeammates: vi.fn() };
  const teammates = new TeammatesImportedListener(suggestions as unknown as SuggestionsService);
  let logged: string[];

  beforeEach(() => {
    vi.resetAllMocks();
    members.applyProfile.mockResolvedValue(true);
    suggestions.replaceTeammates.mockResolvedValue(true);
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
    expect(suggestions.replaceTeammates).not.toHaveBeenCalled();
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

  describe('teammates.imported', () => {
    it.each([
      ['a list', teammatesEvent],
      ['an empty list', { ...teammatesEvent, teammates: [] }],
      ['an ID that is not an individual account', { ...teammatesEvent, teammates: [{ steam64Id: '1'.repeat(17), matches: 1 }] }],
    ])('handles %s and acks', async (_, event) => {
      await expect(teammates.handle(event)).resolves.toBeUndefined();
      expect(suggestions.replaceTeammates).toHaveBeenCalledExactlyOnceWith(event);
    });

    it('acks when the sender is not a member', async () => {
      suggestions.replaceTeammates.mockResolvedValue(false);
      await expect(teammates.handle(teammatesEvent)).resolves.toBeUndefined();
    });

    it.each([
      ['null', null],
      ['userId missing', { ...teammatesEvent, userId: undefined }],
      ['steam64Id missing', { ...teammatesEvent, steam64Id: undefined }],
      ['teammates missing', { ...teammatesEvent, teammates: undefined }],
      ['a null teammate', { ...teammatesEvent, teammates: [null] }],
      ['a teammate without an ID', { ...teammatesEvent, teammates: [{ matches: 3 }] }],
      ['0 matches', { ...teammatesEvent, teammates: [{ steam64Id: '76561198000000002', matches: 0 }] }],
      ['too many matches for the column', { ...teammatesEvent, teammates: [{ steam64Id: '76561198000000002', matches: 2 ** 31 }] }],
    ])('invalid (%s) → dead-letter queue', async (_, event) => {
      expectDeadLettered(await teammates.handle(event));
    });

    it('database error → throws, so the message is not lost', async () => {
      suggestions.replaceTeammates.mockRejectedValue(new Error('connection lost'));
      await expect(teammates.handle(teammatesEvent)).rejects.toThrow('connection lost');
    });
  });

  it('never logs a name or a Steam64 ID, valid message or not', async () => {
    await profiles.handle(profileEvent);
    await profiles.handle({ ...profileEvent, userId: 'bad' });
    await deletions.handle(deletedEvent);
    await teammates.handle(teammatesEvent);
    await teammates.handle({ ...teammatesEvent, userId: 'bad' });
    expect(logged).toHaveLength(5);
    expect(logged.join()).not.toMatch(/Rasmus|7656119/);
  });
});
