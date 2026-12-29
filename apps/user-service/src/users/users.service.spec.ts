import { ConflictException, UnsupportedMediaTypeException } from '@nestjs/common';
import { QueryFailedError, type Repository } from 'typeorm';
import type { StorageService } from '../storage/storage.service.js';
import { processAvatarImage } from './avatar-image.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

// The real sharp processing is tested in avatar-image.spec.ts; here we only test the flow.
vi.mock('./avatar-image.js', () => ({
  AVATAR_CONTENT_TYPE: 'image/webp',
  processAvatarImage: vi.fn(),
}));

describe('UsersService', () => {
  // The insert chain: createQueryBuilder().insert().into().values().orIgnore().execute()
  const insertChain = {
    insert: vi.fn(),
    into: vi.fn(),
    values: vi.fn(),
    orIgnore: vi.fn(),
    execute: vi.fn(),
  };
  const repository = {
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    findOneByOrFail: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(() => insertChain),
  };
  const storage = { upload: vi.fn(), delete: vi.fn(), getSignedReadUrl: vi.fn() };
  const service = new UsersService(
    repository as unknown as Repository<User>,
    storage as unknown as StorageService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    insertChain.insert.mockReturnValue(insertChain);
    insertChain.into.mockReturnValue(insertChain);
    insertChain.values.mockReturnValue(insertChain);
    insertChain.orIgnore.mockReturnValue(insertChain);
    insertChain.execute.mockResolvedValue(undefined);
  });

  describe('findById', () => {
    it('looks the user up by their Keycloak sub', async () => {
      const user = { id: 'user-1', steam64Id: '76561198000000000' } as User;
      repository.findOneBy.mockResolvedValue(user);

      await expect(service.findById('user-1')).resolves.toBe(user);
      expect(repository.findOneBy).toHaveBeenCalledWith({ id: 'user-1' });
    });

    it('returns null when the user does not exist', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.findById('missing')).resolves.toBeNull();
    });
  });

  describe('findSteam64Id', () => {
    it('consent given and linked → the ID, reading only the needed columns', async () => {
      repository.findOne.mockResolvedValue({ steam64Id: '76561198034202275', consentGiven: true });

      await expect(service.findSteam64Id('user-1')).resolves.toBe('76561198034202275');
      expect(repository.findOne).toHaveBeenCalledWith({
        select: { steam64Id: true, consentGiven: true },
        where: { id: 'user-1' },
      });
    });

    it.each([
      ['no user row', null],
      ['no linked Steam64 ID', { steam64Id: null, consentGiven: true }],
      ['consent not given', { steam64Id: '76561198034202275', consentGiven: false }],
    ])('%s → null', async (_, row) => {
      repository.findOne.mockResolvedValue(row);
      await expect(service.findSteam64Id('user-1')).resolves.toBeNull();
    });
  });

  describe('findOrCreate', () => {
    it('returns the existing row without inserting', async () => {
      const user = { id: 'user-1' } as User;
      repository.findOneBy.mockResolvedValue(user);

      await expect(service.findOrCreate('user-1')).resolves.toBe(user);
      expect(repository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('creates the row on first visit, ignoring a concurrent insert', async () => {
      const created = { id: 'user-1', steam64Id: null, consentGiven: false } as User;
      repository.findOneBy.mockResolvedValue(null);
      repository.findOneByOrFail.mockResolvedValue(created);

      await expect(service.findOrCreate('user-1')).resolves.toBe(created);
      expect(insertChain.values).toHaveBeenCalledWith({ id: 'user-1' });
      expect(insertChain.orIgnore).toHaveBeenCalled(); // ON CONFLICT DO NOTHING
      expect(repository.findOneByOrFail).toHaveBeenCalledWith({ id: 'user-1' });
    });
  });

  describe('updateConsent', () => {
    it('updates only the consent column and returns the updated row', async () => {
      const updated = { id: 'user-1', consentGiven: true } as User;
      repository.update.mockResolvedValue({ affected: 1 });
      repository.findOneBy.mockResolvedValue(updated);

      await expect(service.updateConsent('user-1', true)).resolves.toBe(updated);
      expect(repository.update).toHaveBeenCalledWith({ id: 'user-1' }, { consentGiven: true });
    });

    it('returns null when the user has no row', async () => {
      repository.update.mockResolvedValue({ affected: 0 });

      await expect(service.updateConsent('missing', true)).resolves.toBeNull();
      expect(repository.findOneBy).not.toHaveBeenCalled();
    });
  });

  describe('updateSteam64Id', () => {
    const steam64Id = '76561198000000000';

    it('links the ID for a user who has consented', async () => {
      const updated = { id: 'user-1', consentGiven: true, steam64Id } as User;
      repository.findOneBy
        .mockResolvedValueOnce({ id: 'user-1', consentGiven: true, steam64Id: null } as User)
        .mockResolvedValueOnce(updated);
      repository.update.mockResolvedValue({ affected: 1 });

      await expect(service.updateSteam64Id('user-1', steam64Id)).resolves.toBe(updated);
      expect(repository.update).toHaveBeenCalledWith({ id: 'user-1', consentGiven: true }, { steam64Id });
    });

    it('returns null when the user has no row', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.updateSteam64Id('missing', steam64Id)).resolves.toBeNull();
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('throws 409 when consent has not been given', async () => {
      repository.findOneBy.mockResolvedValue({ id: 'user-1', consentGiven: false } as User);

      await expect(service.updateSteam64Id('user-1', steam64Id)).rejects.toThrow(ConflictException);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('throws 409 when another user already linked the ID', async () => {
      repository.findOneBy.mockResolvedValue({ id: 'user-1', consentGiven: true } as User);
      repository.update.mockRejectedValue(
        new QueryFailedError('UPDATE', [], Object.assign(new Error('duplicate key'), { code: '23505' })),
      );

      await expect(service.updateSteam64Id('user-1', steam64Id)).rejects.toThrow(
        'This Steam64 ID is already linked to another account',
      );
    });

    it('rethrows other database errors', async () => {
      repository.findOneBy.mockResolvedValue({ id: 'user-1', consentGiven: true } as User);
      repository.update.mockRejectedValue(new Error('connection lost'));

      await expect(service.updateSteam64Id('user-1', steam64Id)).rejects.toThrow('connection lost');
    });
  });

  describe('setAvatar', () => {
    const upload = Buffer.from('uploaded bytes');
    const processed = Buffer.from('512x512 webp');
    const consented = (avatarKey: string | null) => ({ id: 'user-1', consentGiven: true, avatarKey }) as User;

    beforeEach(() => {
      vi.mocked(processAvatarImage).mockResolvedValue(processed);
      storage.upload.mockResolvedValue(undefined);
      storage.delete.mockResolvedValue(undefined);
    });

    it('stores the processed image under a new key, links it, then deletes the old file', async () => {
      const updated = consented('new');
      repository.findOneBy.mockResolvedValueOnce(consented('avatars/user-1/old.webp')).mockResolvedValueOnce(updated);
      repository.update.mockResolvedValue({ affected: 1 });

      await expect(service.setAvatar('user-1', upload)).resolves.toBe(updated);

      expect(processAvatarImage).toHaveBeenCalledWith(upload);
      const [newKey, body, contentType] = storage.upload.mock.calls[0];
      expect(newKey).toMatch(/^avatars\/user-1\/[0-9a-f-]{36}\.webp$/);
      expect(body).toBe(processed); // the re-encoded image, never the uploaded bytes
      expect(contentType).toBe('image/webp');
      expect(repository.update).toHaveBeenCalledWith({ id: 'user-1' }, { avatarKey: newKey });
      expect(storage.delete).toHaveBeenCalledWith('avatars/user-1/old.webp');
    });

    it('does not delete anything when the user had no picture before', async () => {
      repository.findOneBy.mockResolvedValueOnce(consented(null)).mockResolvedValueOnce(consented('new'));
      repository.update.mockResolvedValue({ affected: 1 });

      await service.setAvatar('user-1', upload);

      expect(storage.delete).not.toHaveBeenCalled();
    });

    it('returns null when the user has no row, without storing anything', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.setAvatar('missing', upload)).resolves.toBeNull();
      expect(storage.upload).not.toHaveBeenCalled();
    });

    it('throws 409 before processing when consent has not been given', async () => {
      repository.findOneBy.mockResolvedValue({ id: 'user-1', consentGiven: false, avatarKey: null } as User);

      await expect(service.setAvatar('user-1', upload)).rejects.toThrow(ConflictException);
      expect(processAvatarImage).not.toHaveBeenCalled();
      expect(storage.upload).not.toHaveBeenCalled();
    });

    it('stores nothing when the image is rejected', async () => {
      repository.findOneBy.mockResolvedValue(consented(null));
      vi.mocked(processAvatarImage).mockRejectedValue(new UnsupportedMediaTypeException());

      await expect(service.setAvatar('user-1', upload)).rejects.toThrow(UnsupportedMediaTypeException);
      expect(storage.upload).not.toHaveBeenCalled();
    });

    it('deletes the new file and keeps the old one when the database update fails', async () => {
      repository.findOneBy.mockResolvedValue(consented('avatars/user-1/old.webp'));
      repository.update.mockRejectedValue(new Error('connection lost'));

      await expect(service.setAvatar('user-1', upload)).rejects.toThrow('connection lost');

      const [newKey] = storage.upload.mock.calls[0];
      expect(storage.delete).toHaveBeenCalledWith(newKey);
      expect(storage.delete).not.toHaveBeenCalledWith('avatars/user-1/old.webp');
    });

    it('still succeeds when the old file cannot be deleted (only logged)', async () => {
      const updated = consented('new');
      repository.findOneBy.mockResolvedValueOnce(consented('avatars/user-1/old.webp')).mockResolvedValueOnce(updated);
      repository.update.mockResolvedValue({ affected: 1 });
      storage.delete.mockRejectedValue(new Error('storage down'));

      await expect(service.setAvatar('user-1', upload)).resolves.toBe(updated);
    });
  });

  describe('removeAvatar', () => {
    it('clears the key, then deletes the file', async () => {
      repository.findOneBy.mockResolvedValue({ id: 'user-1', avatarKey: 'avatars/user-1/a.webp' } as User);
      repository.update.mockResolvedValue({ affected: 1 });
      storage.delete.mockResolvedValue(undefined);

      await expect(service.removeAvatar('user-1')).resolves.toBe(true);
      expect(repository.update).toHaveBeenCalledWith({ id: 'user-1' }, { avatarKey: null });
      expect(storage.delete).toHaveBeenCalledWith('avatars/user-1/a.webp');
    });

    it('does nothing when there is no picture (idempotent)', async () => {
      repository.findOneBy.mockResolvedValue({ id: 'user-1', avatarKey: null } as User);

      await expect(service.removeAvatar('user-1')).resolves.toBe(true);
      expect(repository.update).not.toHaveBeenCalled();
      expect(storage.delete).not.toHaveBeenCalled();
    });

    it('returns false when the user has no row', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.removeAvatar('missing')).resolves.toBe(false);
    });
  });

  describe('getAvatarUrl', () => {
    it('signs a temporary link for the stored key', async () => {
      storage.getSignedReadUrl.mockResolvedValue('https://files.example.com/signed');

      await expect(service.getAvatarUrl({ avatarKey: 'avatars/user-1/a.webp' } as User)).resolves.toBe(
        'https://files.example.com/signed',
      );
      expect(storage.getSignedReadUrl).toHaveBeenCalledWith('avatars/user-1/a.webp');
    });

    it('returns null without signing when there is no picture', async () => {
      await expect(service.getAvatarUrl({ avatarKey: null } as User)).resolves.toBeNull();
      expect(storage.getSignedReadUrl).not.toHaveBeenCalled();
    });
  });

  describe('onboardingStep', () => {
    it('asks for consent first', () => {
      expect(service.onboardingStep({ consentGiven: false, steam64Id: null } as User)).toBe('consent');
    });

    it('asks for a Steam64 ID once consent is given', () => {
      expect(service.onboardingStep({ consentGiven: true, steam64Id: null } as User)).toBe('steam64_id');
    });

    it('is done when both are set', () => {
      expect(service.onboardingStep({ consentGiven: true, steam64Id: '76561198000000000' } as User)).toBe('done');
    });
  });
});
