import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { FriendshipsService } from '../friendships/friendships.service.js';
import type { MembersService } from '../members/members.service.js';
import { SuggestionsService } from './suggestions.service.js';
import { Teammate } from './teammate.entity.js';

/** What happens around the queries. Who is a suggestion is tested against a real Postgres (test/). */
describe('SuggestionsService', () => {
  const ME = 'aaaaaaaa-0000-4000-8000-000000000001';
  const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';
  const STEAM64_ID = '76561198000000001';
  const suggestion = { userId: OTHER, displayName: 'Tove', matches: 14 };
  const event = { eventId: 'evt-1', occurredAt: '2027-01-02T12:00:00.000Z', userId: ME, steam64Id: STEAM64_ID, teammates: [] };

  const manager = { query: vi.fn(), findOneBy: vi.fn(), update: vi.fn() };
  const dataSource = { manager, transaction: (work: (m: typeof manager) => unknown) => work(manager) };
  const members = { getOrThrow: vi.fn(), lockMembers: vi.fn() };
  const friendships = { sendRequest: vi.fn() };
  const service = new SuggestionsService(
    dataSource as unknown as DataSource,
    members as unknown as MembersService,
    friendships as unknown as FriendshipsService,
  );

  beforeEach(() => vi.resetAllMocks());

  it.each([
    ['is not a member', null],
    ['has changed their Steam64 ID', { userId: ME, steam64Id: '76561198000000009' }],
  ])('replaceTeammates: the sender %s → false, and nothing is stored', async (_, sender) => {
    manager.findOneBy.mockResolvedValue(sender);
    await expect(service.replaceTeammates(event)).resolves.toBe(false);
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('a suggestion → the request is sent, and hiding works', async () => {
    manager.query.mockResolvedValue([suggestion]);
    friendships.sendRequest.mockResolvedValue({ userId: OTHER, displayName: 'Tove', status: 'PENDING' });

    await expect(service.list(ME)).resolves.toEqual([suggestion]);
    await expect(service.sendRequest(ME, OTHER)).resolves.toMatchObject({ status: 'PENDING' });
    expect(friendships.sendRequest).toHaveBeenCalledWith(ME, OTHER);
    await service.hide(ME, OTHER);
    expect(manager.update).toHaveBeenCalledWith(Teammate, { userId: ME, teammateId: OTHER }, { hidden: true });
  });

  it('not a suggestion → 404, and nothing is sent or hidden', async () => {
    manager.query.mockResolvedValue([]);
    await expect(service.sendRequest(ME, OTHER)).rejects.toThrow(NotFoundException);
    await expect(service.hide(ME, OTHER)).rejects.toThrow(NotFoundException);
    expect(friendships.sendRequest).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });
});
