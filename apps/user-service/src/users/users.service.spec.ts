import { ConflictException, ServiceUnavailableException, UnsupportedMediaTypeException } from '@nestjs/common';
import { QueryFailedError, type Repository } from 'typeorm';
import type { OutboxService } from '../outbox/outbox.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { processAvatarImage } from './avatar-image.js';
import { User } from './user.entity.js';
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
  // The import rate limit: createQueryBuilder().where().andWhere().andWhere().getExists()
  const recentImport = { where: vi.fn(), andWhere: vi.fn(), getExists: vi.fn() };
  /** The transaction's manager: every change and every event must go through it. */
  const manager = {
    findOne: vi.fn(), // SELECT … FOR UPDATE
    findOneBy: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    createQueryBuilder: vi.fn(() => recentImport),
  };
  const outbox = { add: vi.fn() };
  const repository = {
    manager: { transaction: vi.fn((work: (m: typeof manager) => Promise<unknown>) => work(manager)) },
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
    outbox as unknown as OutboxService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    for (const mock of [manager.findOne, manager.findOneBy, manager.update, manager.delete, outbox.add, storage.delete]) {
      mock.mockReset();
    }
    recentImport.where.mockReturnValue(recentImport);
    recentImport.andWhere.mockReturnValue(recentImport);
    recentImport.getExists.mockResolvedValue(false);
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

  const OLD_ID = '76561198000000001';
  const NEW_ID = '76561198000000002';
  const row = (fields: Partial<User> = {}) =>
    ({ id: 'user-1', consentGiven: true, steam64Id: OLD_ID, displayName: null, avatarKey: null, ...fields }) as User;
  /** The events added to the outbox, in order. Fails if one was not added with the transaction's manager. */
  const events = () =>
    outbox.add.mock.calls.map(([usedManager, routingKey, payload]) => {
      expect(usedManager).toBe(manager);
      return [routingKey, payload];
    });

  describe('updateConsent', () => {
    it('give: sets only the flag, no events', async () => {
      const updated = row({ steam64Id: null });
      manager.findOne.mockResolvedValue(row({ consentGiven: false, steam64Id: null }));
      manager.findOneBy.mockResolvedValue(updated);

      await expect(service.updateConsent('user-1', true)).resolves.toBe(updated);
      expect(manager.findOne).toHaveBeenCalledWith(User, { where: { id: 'user-1' }, lock: { mode: 'pessimistic_write' } });
      expect(manager.update).toHaveBeenCalledExactlyOnceWith(User, { id: 'user-1' }, { consentGiven: true });
      expect(events()).toEqual([]);
    });

    it('withdraw: clears the Steam64 ID and picture, sends player.unlinked, then deletes the file', async () => {
      const updated = row({ consentGiven: false, steam64Id: null });
      manager.findOne.mockResolvedValue(row({ avatarKey: 'avatars/user-1/a.webp' }));
      manager.findOneBy.mockResolvedValue(updated);

      await expect(service.updateConsent('user-1', false)).resolves.toBe(updated);
      expect(manager.update).toHaveBeenCalledExactlyOnceWith(
        User,
        { id: 'user-1' },
        { consentGiven: false, steam64Id: null, displayName: null, avatarKey: null },
      );
      expect(events()).toEqual([['player.unlinked', { steam64Id: OLD_ID }]]);
      expect(storage.delete).toHaveBeenCalledExactlyOnceWith('avatars/user-1/a.webp');
    });

    it('withdraw without a linked Steam64 ID → no event', async () => {
      manager.findOne.mockResolvedValue(row({ steam64Id: null }));
      await service.updateConsent('user-1', false);
      expect(events()).toEqual([]);
    });

    it.each([
      ['with', OLD_ID, [['player.unlinked', { steam64Id: OLD_ID }]]],
      ['without', null, []],
    ])('withdraw with a display name, %s a Steam64 ID → an empty player.profile_updated', async (_, steam64Id, before) => {
      manager.findOne.mockResolvedValue(row({ steam64Id, displayName: 'Rasmus' }));
      await service.updateConsent('user-1', false);
      expect(events()).toEqual([
        ...before,
        ['player.profile_updated', { userId: 'user-1', steam64Id: null, displayName: null }],
      ]);
    });

    it('withdraw: the transaction fails → the file is kept', async () => {
      manager.findOne.mockResolvedValue(row({ avatarKey: 'avatars/user-1/a.webp' }));
      outbox.add.mockRejectedValue(new Error('connection lost'));

      await expect(service.updateConsent('user-1', false)).rejects.toThrow('connection lost');
      expect(storage.delete).not.toHaveBeenCalled();
    });

    it.each([true, false])('already %s → no change, no events', async (consentGiven) => {
      const current = row({ consentGiven });
      manager.findOne.mockResolvedValue(current);

      await expect(service.updateConsent('user-1', consentGiven)).resolves.toBe(current);
      expect(manager.update).not.toHaveBeenCalled();
      expect(events()).toEqual([]);
    });

    it('returns null when the user has no row', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(service.updateConsent('missing', true)).resolves.toBeNull();
      expect(manager.update).not.toHaveBeenCalled();
    });
  });

  describe('updateSteam64Id', () => {
    it('first link: player.linked and import.requested', async () => {
      const updated = row({ steam64Id: NEW_ID });
      manager.findOne.mockResolvedValue(row({ steam64Id: null }));
      manager.findOneBy.mockResolvedValue(updated);

      await expect(service.updateSteam64Id('user-1', NEW_ID)).resolves.toBe(updated);
      expect(manager.update).toHaveBeenCalledWith(User, { id: 'user-1' }, { steam64Id: NEW_ID });
      expect(events()).toEqual([
        ['player.linked', { steam64Id: NEW_ID }],
        ['import.requested', { userId: 'user-1', steam64Id: NEW_ID }],
      ]);
    });

    it('another ID: the old one is unlinked first', async () => {
      manager.findOne.mockResolvedValue(row());

      await service.updateSteam64Id('user-1', NEW_ID);
      expect(events()).toEqual([
        ['player.unlinked', { steam64Id: OLD_ID }],
        ['player.linked', { steam64Id: NEW_ID }],
        ['import.requested', { userId: 'user-1', steam64Id: NEW_ID }],
      ]);
    });

    it('with a display name: player.profile_updated with the new ID, before the import', async () => {
      manager.findOne.mockResolvedValue(row({ displayName: 'Rasmus' }));

      await service.updateSteam64Id('user-1', NEW_ID);
      expect(events()).toEqual([
        ['player.unlinked', { steam64Id: OLD_ID }],
        ['player.linked', { steam64Id: NEW_ID }],
        ['player.profile_updated', { userId: 'user-1', steam64Id: NEW_ID, displayName: 'Rasmus' }],
        ['import.requested', { userId: 'user-1', steam64Id: NEW_ID }],
      ]);
    });

    it('the same ID → no change, no events', async () => {
      const current = row();
      manager.findOne.mockResolvedValue(current);

      await expect(service.updateSteam64Id('user-1', OLD_ID)).resolves.toBe(current);
      expect(manager.update).not.toHaveBeenCalled();
      expect(events()).toEqual([]);
    });

    it('returns null when the user has no row', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(service.updateSteam64Id('missing', NEW_ID)).resolves.toBeNull();
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('throws 409 when consent has not been given', async () => {
      manager.findOne.mockResolvedValue(row({ consentGiven: false, steam64Id: null }));

      await expect(service.updateSteam64Id('user-1', NEW_ID)).rejects.toThrow(ConflictException);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('throws 409 when another user already linked the ID, without events', async () => {
      manager.findOne.mockResolvedValue(row());
      manager.update.mockRejectedValue(
        new QueryFailedError('UPDATE', [], Object.assign(new Error('duplicate key'), { code: '23505' })),
      );

      await expect(service.updateSteam64Id('user-1', NEW_ID)).rejects.toThrow(
        'This Steam64 ID is already linked to another account',
      );
      expect(events()).toEqual([]);
    });

    it('rethrows other database errors', async () => {
      manager.findOne.mockResolvedValue(row());
      manager.update.mockRejectedValue(new Error('connection lost'));

      await expect(service.updateSteam64Id('user-1', NEW_ID)).rejects.toThrow('connection lost');
    });
  });

  describe('updateDisplayName', () => {
    it('a new name: saves it and sends player.profile_updated', async () => {
      const updated = row({ displayName: 'Rasmus' });
      manager.findOne.mockResolvedValue(row({ displayName: 'Old' }));
      manager.findOneBy.mockResolvedValue(updated);

      await expect(service.updateDisplayName('user-1', 'Rasmus')).resolves.toBe(updated);
      expect(manager.update).toHaveBeenCalledExactlyOnceWith(User, { id: 'user-1' }, { displayName: 'Rasmus' });
      expect(events()).toEqual([
        ['player.profile_updated', { userId: 'user-1', steam64Id: OLD_ID, displayName: 'Rasmus' }],
      ]);
    });

    it('no linked Steam64 ID → saved, no event', async () => {
      manager.findOne.mockResolvedValue(row({ steam64Id: null }));

      await service.updateDisplayName('user-1', 'Rasmus');
      expect(manager.update).toHaveBeenCalledWith(User, { id: 'user-1' }, { displayName: 'Rasmus' });
      expect(events()).toEqual([]);
    });

    it('the same name → no change, no events', async () => {
      const current = row({ displayName: 'Rasmus' });
      manager.findOne.mockResolvedValue(current);

      await expect(service.updateDisplayName('user-1', 'Rasmus')).resolves.toBe(current);
      expect(manager.update).not.toHaveBeenCalled();
      expect(events()).toEqual([]);
    });

    it('throws 409 when consent has not been given', async () => {
      manager.findOne.mockResolvedValue(row({ consentGiven: false, steam64Id: null }));

      await expect(service.updateDisplayName('user-1', 'Rasmus')).rejects.toThrow(ConflictException);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('returns null when the user has no row', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(service.updateDisplayName('missing', 'Rasmus')).resolves.toBeNull();
      expect(manager.update).not.toHaveBeenCalled();
    });
  });

  describe('requestImport', () => {
    it('sends import.requested', async () => {
      manager.findOne.mockResolvedValue(row());

      await expect(service.requestImport('user-1')).resolves.toBe(true);
      expect(events()).toEqual([['import.requested', { userId: 'user-1', steam64Id: OLD_ID }]]);
    });

    it('with a display name: sends the profile again, before the import', async () => {
      manager.findOne.mockResolvedValue(row({ displayName: 'Rasmus' }));

      await service.requestImport('user-1');
      expect(events()).toEqual([
        ['player.profile_updated', { userId: 'user-1', steam64Id: OLD_ID, displayName: 'Rasmus' }],
        ['import.requested', { userId: 'user-1', steam64Id: OLD_ID }],
      ]);
    });

    it.each([
      ['consent not given', { consentGiven: false, steam64Id: null }],
      ['no linked Steam64 ID', { steam64Id: null }],
    ])('%s → 409', async (_, fields) => {
      manager.findOne.mockResolvedValue(row(fields));
      await expect(service.requestImport('user-1')).rejects.toThrow(ConflictException);
      expect(events()).toEqual([]);
    });

    it('requested less than a minute ago → 429', async () => {
      manager.findOne.mockResolvedValue(row());
      recentImport.getExists.mockResolvedValue(true);

      await expect(service.requestImport('user-1')).rejects.toMatchObject({ status: 429 });
      expect(events()).toEqual([]);
    });

    it('returns false when the user has no row', async () => {
      manager.findOne.mockResolvedValue(null);
      await expect(service.requestImport('missing')).resolves.toBe(false);
    });
  });

  describe('deleteAccount', () => {
    /** The row as read before the transaction, and as locked inside it. */
    function stored(before: User | null, locked: User | null = before) {
      repository.findOneBy.mockResolvedValue(before);
      manager.findOne.mockResolvedValue(locked);
    }

    it('deletes the picture first, then the row, and sends both events', async () => {
      stored(row({ avatarKey: 'avatars/user-1/a.webp' }));

      await service.deleteAccount('user-1');
      expect(storage.delete).toHaveBeenCalledExactlyOnceWith('avatars/user-1/a.webp');
      expect(manager.delete).toHaveBeenCalledWith(User, { id: 'user-1' });
      expect(storage.delete.mock.invocationCallOrder[0]).toBeLessThan(manager.delete.mock.invocationCallOrder[0]);
      expect(events()).toEqual([
        ['player.unlinked', { steam64Id: OLD_ID }],
        ['user.deleted', { userId: 'user-1' }],
      ]);
    });

    it('no linked Steam64 ID → only user.deleted', async () => {
      stored(row({ steam64Id: null }));
      await service.deleteAccount('user-1');
      expect(events()).toEqual([['user.deleted', { userId: 'user-1' }]]);
    });

    it('the picture cannot be deleted → 503, nothing changed', async () => {
      stored(row({ avatarKey: 'avatars/user-1/a.webp' }));
      storage.delete.mockRejectedValue(new Error('storage down'));

      await expect(service.deleteAccount('user-1')).rejects.toThrow(ServiceUnavailableException);
      expect(repository.manager.transaction).not.toHaveBeenCalled();
    });

    it('no row → done, no events', async () => {
      stored(null);
      await expect(service.deleteAccount('missing')).resolves.toBeUndefined();
      expect(repository.manager.transaction).not.toHaveBeenCalled();
    });

    it('a parallel DELETE was faster → no second set of events', async () => {
      stored(row(), null);
      await service.deleteAccount('user-1');
      expect(manager.delete).not.toHaveBeenCalled();
      expect(events()).toEqual([]);
    });

    it('a picture uploaded in the meantime is deleted too', async () => {
      stored(row({ avatarKey: 'avatars/user-1/a.webp' }), row({ avatarKey: 'avatars/user-1/b.webp' }));
      await service.deleteAccount('user-1');
      expect(storage.delete.mock.calls).toEqual([['avatars/user-1/a.webp'], ['avatars/user-1/b.webp']]);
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
