import type { DataSource } from 'typeorm';
import { Member } from './member.entity.js';
import { MembersService } from './members.service.js';

/** The logic around friend codes. The events and the SQL are tested against a real Postgres (test/). */
describe('MembersService', () => {
  const manager = {
    query: vi.fn(),
    findOneBy: vi.fn(),
    existsBy: vi.fn(),
    update: vi.fn(),
  };
  const dataSource = { manager, transaction: (work: (m: typeof manager) => unknown) => work(manager) };
  const service = new MembersService(dataSource as unknown as DataSource);
  const notAMember = { status: 409, response: { statusCode: 409, code: 'NOT_A_MEMBER' } };

  beforeEach(() => {
    vi.resetAllMocks();
    manager.findOneBy.mockResolvedValue({ userId: 'user-1', friendCode: 'OLDCODE2' } as Member);
  });

  it('renewFriendCode: a code that is taken → tries another one', async () => {
    manager.existsBy.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const { friendCode } = await service.renewFriendCode('user-1');

    expect(manager.existsBy).toHaveBeenCalledTimes(2);
    expect(friendCode).toBe(manager.existsBy.mock.calls[1][1].friendCode);
    expect(manager.update).toHaveBeenCalledExactlyOnceWith(Member, { userId: 'user-1' }, { friendCode });
  });

  it('renewFriendCode: gives up after 5 taken codes and changes nothing', async () => {
    manager.existsBy.mockResolvedValue(true);

    await expect(service.renewFriendCode('user-1')).rejects.toThrow('No unused friend code');
    expect(manager.existsBy).toHaveBeenCalledTimes(5);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('not a member → 409 NOT_A_MEMBER', async () => {
    manager.findOneBy.mockResolvedValue(null);

    await expect(service.getOrThrow('user-1')).rejects.toMatchObject(notAMember);
    await expect(service.setDiscoverable('user-1', true)).rejects.toMatchObject(notAMember);
    await expect(service.renewFriendCode('user-1')).rejects.toMatchObject(notAMember);
  });
});
