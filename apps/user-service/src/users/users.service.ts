import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Events } from 'contracts';
import { type EntityManager, QueryFailedError, Repository } from 'typeorm';
import { OutboxEvent } from '../outbox/outbox-event.entity.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { StorageService } from '../storage/storage.service.js';
import { AVATAR_CONTENT_TYPE, processAvatarImage } from './avatar-image.js';
import type { OnboardingStep } from './dto/profile.response.js';
import { User } from './user.entity.js';

/** A user can request an import at most once in this many seconds. */
const IMPORT_COOLDOWN_SECONDS = 60;

/**
 * Profile, consent, Steam64 ID, display name and account deletion.
 *
 * Every change that other services must know about runs in ONE transaction that
 *   1. locks the user's row (lockUser), so parallel requests for the same user wait for each other
 *      and never act on an old state,
 *   2. changes the row,
 *   3. adds the events to the outbox.
 * Either all of it is saved or nothing is.
 */
@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly storage: StorageService,
    private readonly outbox: OutboxService,
  ) {}

  async findById(userId: string): Promise<User | null> {
    return this.users.findOneBy({ id: userId });
  }

  /**
   * The Steam64 ID other services may use for this user, or null if the user has no row, has not
   * linked one, or has not given consent (withdrawing consent takes effect on the next request).
   * Runs on every gateway request that needs it, so it reads only the two columns it uses.
   */
  async findSteam64Id(userId: string): Promise<string | null> {
    const user = await this.users.findOne({
      select: { steam64Id: true, consentGiven: true },
      where: { id: userId },
    });
    return user?.consentGiven ? user.steam64Id : null;
  }

  /**
   * The user's row, created on their first visit.
   *
   * The insert is `INSERT ... ON CONFLICT DO NOTHING`, one statement: if two requests
   * arrive at once (e.g. two tabs), both inserts are safe and only one row is created.
   * A "find, then insert if missing" in two steps would let both requests insert and
   * the second would fail on the primary key.
   */
  async findOrCreate(userId: string): Promise<User> {
    const existing = await this.users.findOneBy({ id: userId });
    if (existing) {
      return existing;
    }

    await this.users.createQueryBuilder().insert().into(User).values({ id: userId }).orIgnore().execute();
    return this.users.findOneByOrFail({ id: userId });
  }

  /**
   * Gives or withdraws consent. Returns the updated row, or null if the user has no row.
   *
   * Giving consent only sets the flag: there is no Steam64 ID yet, so nothing to tell anyone.
   * Withdrawing also removes the personal data we hold (Steam64 ID, display name and
   * picture). player.unlinked and an empty player.profile_updated make the other services delete
   * theirs. Withdrawing twice changes nothing.
   */
  async updateConsent(userId: string, consentGiven: boolean): Promise<User | null> {
    let oldAvatarKey: string | null = null;

    const updated = await this.users.manager.transaction(async (manager) => {
      const user = await this.lockUser(manager, userId);
      if (!user || user.consentGiven === consentGiven) {
        return user;
      }
      if (consentGiven) {
        await manager.update(User, { id: userId }, { consentGiven: true });
      } else {
        await manager.update(
          User,
          { id: userId },
          { consentGiven: false, steam64Id: null, displayName: null, avatarKey: null },
        );
        if (user.steam64Id) {
          await this.outbox.add(manager, Events.PlayerUnlinked, { steam64Id: user.steam64Id });
        }
        if (user.displayName) {
          await this.addProfileUpdated(manager, userId, null, null);
        }
        oldAvatarKey = user.avatarKey;
      }
      return manager.findOneBy(User, { id: userId });
    });

    // After the commit: if the transaction had failed, the user would still need the file.
    if (oldAvatarKey) {
      await this.deleteFileQuietly(oldAvatarKey);
    }
    return updated;
  }

  /**
   * Links a Steam64 ID to the user, or replaces the linked one, and starts an import for it.
   * Returns the updated row, or null if the user has no row. The same ID again changes nothing.
   *
   * 409 if the user has not given consent yet: the Steam64 ID is personal data, and the
   * backend enforces the onboarding order instead of trusting the frontend.
   * 409 if another user already linked this ID: the unique index rejects the UPDATE
   * (Postgres error 23505). No lookup first, so two concurrent requests can't both pass.
   */
  async updateSteam64Id(userId: string, steam64Id: string): Promise<User | null> {
    try {
      return await this.users.manager.transaction(async (manager) => {
        const user = await this.lockUser(manager, userId);
        if (!user) {
          return null;
        }
        if (!user.consentGiven) {
          throw new ConflictException('Consent must be given before linking a Steam64 ID');
        }
        if (user.steam64Id === steam64Id) {
          return user;
        }

        await manager.update(User, { id: userId }, { steam64Id });
        // steam64_id is unique, so nobody else has the old ID: its data can be deleted.
        if (user.steam64Id) {
          await this.outbox.add(manager, Events.PlayerUnlinked, { steam64Id: user.steam64Id });
        }
        await this.outbox.add(manager, Events.PlayerLinked, { steam64Id });
        // Before the import: friend-service must know the new ID when the imported teammates arrive.
        if (user.displayName) {
          await this.addProfileUpdated(manager, userId, steam64Id, user.displayName);
        }
        await this.outbox.add(manager, Events.ImportRequested, { userId, steam64Id });
        return manager.findOneBy(User, { id: userId });
      });
    } catch (error) {
      // Caught outside the transaction: after an error Postgres only accepts a rollback.
      if (isUniqueViolation(error)) {
        throw new ConflictException('This Steam64 ID is already linked to another account');
      }
      throw error;
    }
  }

  /**
   * Sets the name other players see. Returns the updated row, or null if the user has no row.
   * The same name again changes nothing. The DTO has already trimmed, normalised and checked it.
   *
   * 409 if the user has not given consent yet (a name is personal data, same rule as Steam64 ID).
   * Without a linked Steam64 ID the name is only saved: updateSteam64Id sends the event later.
   */
  async updateDisplayName(userId: string, displayName: string): Promise<User | null> {
    return this.users.manager.transaction(async (manager) => {
      const user = await this.lockUser(manager, userId);
      if (!user) {
        return null;
      }
      if (!user.consentGiven) {
        throw new ConflictException('Consent must be given before choosing a display name');
      }
      if (user.displayName === displayName) {
        return user;
      }

      await manager.update(User, { id: userId }, { displayName });
      if (user.steam64Id) {
        await this.addProfileUpdated(manager, userId, user.steam64Id, displayName);
      }
      return manager.findOneBy(User, { id: userId });
    });
  }

  /**
   * Asks leetify-service to import the user's matches again. Returns false if the user has no row.
   *
   * 409 without consent or a linked Steam64 ID. 429 if an import was requested less than a minute
   * ago, also when that one came from linking the ID. The outbox already stores every request, so it
   * is the rate limiter too; the row lock makes two simultaneous clicks count one after the other.
   */
  async requestImport(userId: string): Promise<boolean> {
    return this.users.manager.transaction(async (manager) => {
      const user = await this.lockUser(manager, userId);
      if (!user) {
        return false;
      }
      if (!user.consentGiven || !user.steam64Id) {
        throw new ConflictException('Give consent and link a Steam64 ID before importing');
      }

      const requestedRecently = await manager
        .createQueryBuilder(OutboxEvent, 'event')
        .where('event.routingKey = :routingKey', { routingKey: Events.ImportRequested })
        .andWhere(`event.payload->>'userId' = :userId`, { userId })
        .andWhere('event.createdAt > now() - make_interval(secs => :seconds)', { seconds: IMPORT_COOLDOWN_SECONDS })
        .getExists();
      if (requestedRecently) {
        throw new HttpException('An import was requested less than a minute ago', HttpStatus.TOO_MANY_REQUESTS);
      }

      // Nothing changed, but sending the profile again corrects a copy that is out of date.
      if (user.displayName) {
        await this.addProfileUpdated(manager, userId, user.steam64Id, user.displayName);
      }
      await this.outbox.add(manager, Events.ImportRequested, { userId, steam64Id: user.steam64Id });
      return true;
    });
  }

  /**
   * Deletes everything MapPick stores about the user (GDPR). The login itself stays in Keycloak:
   * the user deletes it there, so this service needs no Keycloak admin rights.
   * Deleting an account that is already gone is fine (idempotent) and sends no events.
   *
   * The picture goes first: once the row is gone, nothing remembers the file's key and it would
   * stay in storage forever. 503 if that fails: nothing has changed and the user can try again.
   */
  async deleteAccount(userId: string): Promise<void> {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) {
      return;
    }
    if (user.avatarKey) {
      try {
        await this.storage.delete(user.avatarKey);
      } catch (error) {
        this.logger.warn(`Account not deleted, storage failed: ${(error as Error).message}`);
        throw new ServiceUnavailableException('Could not delete the profile picture, try again later');
      }
    }

    const lastAvatarKey = await this.users.manager.transaction(async (manager) => {
      const current = await this.lockUser(manager, userId);
      if (!current) {
        return null; // a second DELETE was faster and sent the events
      }
      await manager.delete(User, { id: userId });
      if (current.steam64Id) {
        await this.outbox.add(manager, Events.PlayerUnlinked, { steam64Id: current.steam64Id });
      }
      await this.outbox.add(manager, Events.UserDeleted, { userId });
      return current.avatarKey;
    });

    // Only if a new picture was uploaded between the two steps above.
    if (lastAvatarKey && lastAvatarKey !== user.avatarKey) {
      await this.deleteFileQuietly(lastAvatarKey);
    }
  }

  /**
   * Replaces the user's profile picture. Returns the updated row, or null if the user has no row.
   *
   * Order matters, so a failure never leaves the user pointing at a missing file:
   *   1. process the image (400/415 for bad files, nothing stored yet),
   *   2. upload it under a NEW random key,
   *   3. point the user's avatar_key at the new key (if this fails, delete the new file),
   *   4. delete the old file. If that fails we only log it: an orphaned file is harmless,
   *      the user already has their new picture.
   * A new key per upload means an old signed link can never show the new picture by mistake.
   *
   * 409 if the user has not given consent yet (a photo is personal data, same rule as Steam64 ID).
   */
  async setAvatar(userId: string, upload: Buffer): Promise<User | null> {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) {
      return null;
    }
    if (!user.consentGiven) {
      throw new ConflictException('Consent must be given before uploading a profile picture');
    }

    const image = await processAvatarImage(upload);
    const newKey = `avatars/${userId}/${randomUUID()}.webp`;
    await this.storage.upload(newKey, image, AVATAR_CONTENT_TYPE);

    try {
      const result = await this.users.update({ id: userId }, { avatarKey: newKey });
      if (result.affected === 0) {
        // The user was deleted while we were uploading.
        await this.deleteFileQuietly(newKey);
        return null;
      }
    } catch (error) {
      await this.deleteFileQuietly(newKey);
      throw error;
    }

    if (user.avatarKey) {
      await this.deleteFileQuietly(user.avatarKey);
    }
    return this.users.findOneBy({ id: userId });
  }

  /**
   * Removes the user's profile picture: clears avatar_key, then deletes the file.
   * Returns false if the user has no row. Removing when there is no picture is fine (idempotent).
   */
  async removeAvatar(userId: string): Promise<boolean> {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) {
      return false;
    }
    if (user.avatarKey) {
      await this.users.update({ id: userId }, { avatarKey: null });
      await this.deleteFileQuietly(user.avatarKey);
    }
    return true;
  }

  /**
   * A temporary link to the user's picture, or null if they have none. The bucket is private,
   * so this link is the only way the browser can load the image, and it expires
   * (see SIGNED_URL_TTL_SECONDS).
   */
  async getAvatarUrl(user: User): Promise<string | null> {
    return user.avatarKey ? this.storage.getSignedReadUrl(user.avatarKey) : null;
  }

  /** SELECT … FOR UPDATE: other transactions that want this user's row wait until `manager`'s ends. */
  private async lockUser(manager: EntityManager, userId: string): Promise<User | null> {
    return manager.findOne(User, { where: { id: userId }, lock: { mode: 'pessimistic_write' } });
  }

  /**
   * Adds player.profile_updated to the outbox, in the caller's transaction. The only place that
   * builds this event. Both values null = the user withdrew consent, so consumers delete their copy.
   */
  private async addProfileUpdated(
    manager: EntityManager,
    userId: string,
    steam64Id: string | null,
    displayName: string | null,
  ): Promise<void> {
    await this.outbox.add(manager, Events.PlayerProfileUpdated, { userId, steam64Id, displayName });
  }

  /** Deletes a stored file; logs instead of failing, because a leftover file is harmless. */
  private async deleteFileQuietly(key: string): Promise<void> {
    try {
      await this.storage.delete(key);
    } catch (error) {
      // Log the key only (no personal data): it is a random name under the user's ID.
      this.logger.warn(`Could not delete stored file ${key}: ${(error as Error).message}`);
    }
  }

  /** The next onboarding step for this user (see ProfileResponse). */
  onboardingStep(user: User): OnboardingStep {
    if (!user.consentGiven) {
      return 'consent';
    }
    if (!user.steam64Id) {
      return 'steam64_id';
    }
    return 'done';
  }
}

/** Postgres error 23505 = unique_violation. */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505';
}
