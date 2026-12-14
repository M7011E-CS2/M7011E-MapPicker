import { ConflictException } from '@nestjs/common';
import { QueryFailedError, type Repository } from 'typeorm';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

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
    findOneBy: vi.fn(),
    findOneByOrFail: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(() => insertChain),
  };
  const service = new UsersService(repository as unknown as Repository<User>);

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
