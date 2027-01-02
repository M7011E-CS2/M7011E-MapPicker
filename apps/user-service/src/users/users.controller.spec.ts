import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AuthUser } from 'auth';
import type { User } from './user.entity.js';
import { UsersController } from './users.controller.js';
import type { UsersService } from './users.service.js';

describe('UsersController', () => {
  const usersService = {
    findById: vi.fn(),
    findOrCreate: vi.fn(),
    onboardingStep: vi.fn(),
    requestImport: vi.fn(),
    deleteAccount: vi.fn(),
    updateConsent: vi.fn(),
    updateSteam64Id: vi.fn(),
    updateDisplayName: vi.fn(),
    setAvatar: vi.fn(),
    removeAvatar: vi.fn(),
    getAvatarUrl: vi.fn(),
  };
  const controller = new UsersController(usersService as unknown as UsersService);
  const caller: AuthUser = { userId: 'user-1', roles: [], steam64Id: null };

  beforeEach(() => {
    vi.resetAllMocks();
    usersService.getAvatarUrl.mockResolvedValue(null); // no picture unless a test says otherwise
  });

  describe('PUT /users/me/avatar', () => {
    const file = { buffer: Buffer.from('image bytes') } as Express.Multer.File;

    it('stores the picture and returns the profile with a temporary link', async () => {
      const profile = { id: 'user-1', avatarKey: 'avatars/user-1/a.webp', consentGiven: true } as User;
      usersService.setAvatar.mockResolvedValue(profile);
      usersService.getAvatarUrl.mockResolvedValue('https://files.example.com/signed');

      const result = await controller.uploadMyAvatar(caller, file);

      expect(usersService.setAvatar).toHaveBeenCalledWith('user-1', file.buffer);
      expect(result.avatarUrl).toBe('https://files.example.com/signed');
      // The internal storage key is never part of the response.
      expect(JSON.stringify(result)).not.toContain('avatars/user-1/a.webp');
    });

    it('throws 400 when no file was sent', async () => {
      await expect(controller.uploadMyAvatar(caller, undefined)).rejects.toThrow(BadRequestException);
      expect(usersService.setAvatar).not.toHaveBeenCalled();
    });

    it('throws 404 when the caller has no user row', async () => {
      usersService.setAvatar.mockResolvedValue(null);

      await expect(controller.uploadMyAvatar(caller, file)).rejects.toThrow(NotFoundException);
    });
  });

  describe('DELETE /users/me/avatar', () => {
    it("removes the caller's picture", async () => {
      usersService.removeAvatar.mockResolvedValue(true);

      await expect(controller.removeMyAvatar(caller)).resolves.toBeUndefined();
      expect(usersService.removeAvatar).toHaveBeenCalledWith('user-1');
    });

    it('throws 404 when the caller has no user row', async () => {
      usersService.removeAvatar.mockResolvedValue(false);

      await expect(controller.removeMyAvatar(caller)).rejects.toThrow(NotFoundException);
    });
  });

  describe('DELETE /users/me', () => {
    it("deletes the caller's own account", async () => {
      await expect(controller.deleteMyAccount(caller)).resolves.toBeUndefined();
      expect(usersService.deleteAccount).toHaveBeenCalledWith('user-1');
    });
  });

  describe('POST /users/me/import', () => {
    it('requests an import for the caller', async () => {
      usersService.requestImport.mockResolvedValue(true);

      await expect(controller.requestMyImport(caller)).resolves.toBeUndefined();
      expect(usersService.requestImport).toHaveBeenCalledWith('user-1');
    });

    it('throws 404 when the caller has no user row', async () => {
      usersService.requestImport.mockResolvedValue(false);

      await expect(controller.requestMyImport(caller)).rejects.toThrow(NotFoundException);
    });
  });

  describe('GET /users/me', () => {
    it('returns the profile with the next onboarding step', async () => {
      const createdAt = new Date('2026-12-14T12:00:00Z');
      const profile = { id: 'user-1', avatarKey: null, steam64Id: null, displayName: null, consentGiven: false, createdAt } as User;
      usersService.findOrCreate.mockResolvedValue(profile);
      usersService.onboardingStep.mockReturnValue('consent');

      await expect(controller.getMyProfile(caller)).resolves.toEqual({
        id: 'user-1',
        avatarUrl: null,
        steam64Id: null,
        displayName: null,
        consentGiven: false,
        createdAt,
        onboardingStep: 'consent',
      });
      // The ID comes from the token, so the caller always gets (or creates) their own row.
      expect(usersService.findOrCreate).toHaveBeenCalledWith('user-1');
    });
  });

  describe('PUT /users/me/consent', () => {
    it("updates the caller's consent and returns the profile with the next step", async () => {
      const profile = { id: 'user-1', avatarKey: null, steam64Id: null, consentGiven: true } as User;
      usersService.updateConsent.mockResolvedValue(profile);
      usersService.onboardingStep.mockReturnValue('steam64_id');

      const result = await controller.updateMyConsent(caller, { consentGiven: true });

      expect(usersService.updateConsent).toHaveBeenCalledWith('user-1', true);
      expect(result).toMatchObject({ consentGiven: true, onboardingStep: 'steam64_id' });
    });

    it('throws 404 when the caller has no user row', async () => {
      usersService.updateConsent.mockResolvedValue(null);

      await expect(controller.updateMyConsent(caller, { consentGiven: true })).rejects.toThrow(NotFoundException);
    });
  });

  describe('PUT /users/me/steam64-id', () => {
    it("links the caller's Steam64 ID and returns the profile", async () => {
      const profile = { id: 'user-1', avatarKey: null, steam64Id: '76561198000000000', consentGiven: true } as User;
      usersService.updateSteam64Id.mockResolvedValue(profile);
      usersService.onboardingStep.mockReturnValue('done');

      const result = await controller.updateMySteam64Id(caller, { steam64Id: '76561198000000000' });

      expect(usersService.updateSteam64Id).toHaveBeenCalledWith('user-1', '76561198000000000');
      expect(result).toMatchObject({ steam64Id: '76561198000000000', onboardingStep: 'done' });
    });

    it('throws 404 when the caller has no user row', async () => {
      usersService.updateSteam64Id.mockResolvedValue(null);

      await expect(controller.updateMySteam64Id(caller, { steam64Id: '76561198000000000' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('PUT /users/me/display-name', () => {
    it("sets the caller's display name and returns the profile", async () => {
      usersService.updateDisplayName.mockResolvedValue({ id: 'user-1', displayName: 'Rasmus' } as User);

      const result = await controller.updateMyDisplayName(caller, { displayName: 'Rasmus' });

      expect(usersService.updateDisplayName).toHaveBeenCalledWith('user-1', 'Rasmus');
      expect(result).toMatchObject({ id: 'user-1', displayName: 'Rasmus' });
    });

    it('throws 404 when the caller has no user row', async () => {
      usersService.updateDisplayName.mockResolvedValue(null);

      await expect(controller.updateMyDisplayName(caller, { displayName: 'Rasmus' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('GET /users/me/steam64-id', () => {
    it("returns the caller's Steam64 ID", async () => {
      usersService.findById.mockResolvedValue({ id: 'user-1', steam64Id: '76561198000000000' } as User);

      await expect(controller.getMySteam64Id(caller)).resolves.toEqual({ steam64Id: '76561198000000000' });
      expect(usersService.findById).toHaveBeenCalledWith('user-1');
    });

    it('returns null when no Steam64 ID is linked yet', async () => {
      usersService.findById.mockResolvedValue({ id: 'user-1', steam64Id: null } as User);

      await expect(controller.getMySteam64Id(caller)).resolves.toEqual({ steam64Id: null });
    });

    it('throws 404 when the caller has no user row', async () => {
      usersService.findById.mockResolvedValue(null);

      await expect(controller.getMySteam64Id(caller)).rejects.toThrow(NotFoundException);
    });
  });
});
