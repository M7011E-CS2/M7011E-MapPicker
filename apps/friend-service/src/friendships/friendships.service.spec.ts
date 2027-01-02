import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { MembersService } from '../members/members.service.js';
import { Friendship } from './friendship.entity.js';
import { FriendshipsService } from './friendships.service.js';

/** Which answer each situation gives. The SQL and the locks are tested against a real Postgres (test/). */
describe('FriendshipsService', () => {
  const ME = 'aaaaaaaa-0000-4000-8000-000000000001';
  const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';
  const PAIR = { userA: ME, userB: OTHER };

  const manager = {
    query: vi.fn(),
    findOne: vi.fn(),
    countBy: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const dataSource = { manager, transaction: (work: (m: typeof manager) => unknown) => work(manager) };
  const members = { getOrThrow: vi.fn(), findByFriendCode: vi.fn() };
  const service = new FriendshipsService(dataSource as unknown as DataSource, members as unknown as MembersService);

  /** What the lookup in `friendships` finds, one value per call. */
  let rows: (Partial<Friendship> | null)[];

  beforeEach(() => {
    vi.resetAllMocks();
    rows = [];
    members.getOrThrow.mockResolvedValue({ userId: ME });
    manager.findOne.mockImplementation(async (entity: unknown, { where }: { where: { userId: string } }) =>
      entity === Friendship ? (rows.shift() ?? null) : { userId: where.userId, displayName: 'Bob' },
    );
  });
  const inserted = [{ user_a: ME }];

  describe('sendRequest', () => {
    it('no row yet → PENDING, without the Steam64 ID', async () => {
      manager.query.mockResolvedValue(inserted);
      manager.countBy.mockResolvedValue(50); // the new one is the 50th
      await expect(service.sendRequest(ME, OTHER)).resolves.toEqual({ userId: OTHER, displayName: 'Bob', status: 'PENDING' });
    });

    it('the 51st unanswered request → 409 TOO_MANY_REQUESTS_SENT', async () => {
      manager.query.mockResolvedValue(inserted);
      manager.countBy.mockResolvedValue(51);
      await expect(service.sendRequest(ME, OTHER)).rejects.toMatchObject({ response: { code: 'TOO_MANY_REQUESTS_SENT' } });
    });

    it.each([
      ['ALREADY_FRIENDS', { status: 'ACCEPTED' as const, requestedBy: OTHER }],
      ['ALREADY_SENT', { status: 'PENDING' as const, requestedBy: ME }],
    ])('→ 409 %s, and nothing changes', async (code, row) => {
      manager.query.mockResolvedValue([]);
      rows = [row];
      await expect(service.sendRequest(ME, OTHER)).rejects.toMatchObject({ status: 409, response: { code } });
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('the other person had already sent one → ACCEPTED', async () => {
      manager.query.mockResolvedValue([]);
      rows = [{ status: 'PENDING', requestedBy: OTHER }];
      await expect(service.sendRequest(ME, OTHER)).resolves.toMatchObject({ status: 'ACCEPTED' });
      expect(manager.update).toHaveBeenCalledWith(Friendship, PAIR, { status: 'ACCEPTED', acceptedAt: expect.any(Date) });
      expect(manager.countBy).not.toHaveBeenCalled(); // accepting never counts against the limit
    });

    it('the row disappears between the insert and the lock → inserts again', async () => {
      manager.query.mockResolvedValueOnce([]).mockResolvedValueOnce(inserted);
      manager.countBy.mockResolvedValue(1);
      await expect(service.sendRequest(ME, OTHER)).resolves.toMatchObject({ status: 'PENDING' });
      expect(manager.query).toHaveBeenCalledTimes(2);
    });

    it('the other person was deleted in the meantime → 404', async () => {
      manager.findOne.mockResolvedValueOnce({ userId: ME }).mockResolvedValueOnce(null);
      await expect(service.sendRequest(ME, OTHER)).rejects.toThrow(NotFoundException);
      expect(manager.query).not.toHaveBeenCalled();
    });
  });

  describe('sendRequestByCode', () => {
    it('unknown code → 404', async () => {
      members.findByFriendCode.mockResolvedValue(null);
      await expect(service.sendRequestByCode(ME, '7K4Q92XD')).rejects.toThrow(NotFoundException);
    });

    it('own code → 409 OWN_CODE', async () => {
      members.findByFriendCode.mockResolvedValue({ userId: ME });
      await expect(service.sendRequestByCode(ME, '7K4Q92XD')).rejects.toMatchObject({ response: { code: 'OWN_CODE' } });
    });
  });

  it('accept, delete a request and remove a friend → 404 when no row matches', async () => {
    manager.update.mockResolvedValue({ affected: 0 });
    manager.delete.mockResolvedValue({ affected: 0 });
    await expect(service.acceptRequest(ME, OTHER)).rejects.toThrow(NotFoundException);
    await expect(service.deleteRequest(ME, OTHER)).rejects.toThrow(NotFoundException);
    await expect(service.removeFriend(ME, OTHER)).rejects.toThrow(NotFoundException);
  });
});
