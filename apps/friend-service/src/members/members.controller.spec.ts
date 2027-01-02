import { NotFoundException } from '@nestjs/common';
import type { AuthUser } from 'auth';
import type { Member } from './member.entity.js';
import { MembersController } from './members.controller.js';
import type { MembersService } from './members.service.js';

describe('MembersController', () => {
  const caller: AuthUser = { userId: 'user-1', roles: [], steam64Id: null };
  const member = {
    userId: 'user-1',
    steam64Id: '76561198000000001',
    displayName: 'Rasmus',
    friendCode: '7K4Q92XD',
    discoverable: false,
    profileChangedAt: new Date(),
    createdAt: new Date(),
  } satisfies Member;
  const response = { displayName: 'Rasmus', friendCode: '7K4Q-92XD', discoverable: false };

  const members = { find: vi.fn(), setDiscoverable: vi.fn(), renewFriendCode: vi.fn() };
  const controller = new MembersController(members as unknown as MembersService);

  it('GET /me returns only the fields in the API document', async () => {
    members.find.mockResolvedValue(member);
    await expect(controller.getMe(caller)).resolves.toEqual(response);
    expect(members.find).toHaveBeenCalledWith('user-1');
  });

  it('GET /me → 404 when the caller is not a member', async () => {
    members.find.mockResolvedValue(null);
    await expect(controller.getMe(caller)).rejects.toThrow(NotFoundException);
  });

  it('PATCH /me changes the caller', async () => {
    members.setDiscoverable.mockResolvedValue({ ...member, discoverable: true });
    await expect(controller.updateMe(caller, { discoverable: true })).resolves.toEqual({ ...response, discoverable: true });
    expect(members.setDiscoverable).toHaveBeenCalledWith('user-1', true);
  });

  it('POST /me/code returns the new code', async () => {
    members.renewFriendCode.mockResolvedValue({ ...member, friendCode: 'ABCDEFGH' });
    await expect(controller.renewCode(caller)).resolves.toMatchObject({ friendCode: 'ABCD-EFGH' });
    expect(members.renewFriendCode).toHaveBeenCalledWith('user-1');
  });
});
