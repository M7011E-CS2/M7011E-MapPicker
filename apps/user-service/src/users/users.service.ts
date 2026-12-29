import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { StorageService } from '../storage/storage.service.js';
import { AVATAR_CONTENT_TYPE, processAvatarImage } from './avatar-image.js';
import type { OnboardingStep } from './dto/profile.response.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly storage: StorageService,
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
   * Sets the user's consent. Returns the updated row, or null if the user has no row.
   *
   * Uses a single UPDATE instead of "load, change, save()": save() inserts the row if it
   * is gone, so a request racing an account deletion would bring the user back.
   */
  async updateConsent(userId: string, consentGiven: boolean): Promise<User | null> {
    const result = await this.users.update({ id: userId }, { consentGiven });
    if (result.affected === 0) {
      return null;
    }
    return this.users.findOneBy({ id: userId });
  }

  /**
   * Links a Steam64 ID to the user. Returns the updated row, or null if the user has no row.
   *
   * 409 if the user has not given consent yet: the Steam64 ID is personal data, and the
   * backend enforces the onboarding order instead of trusting the frontend.
   * 409 if another user already linked this ID: the unique index rejects the UPDATE
   * (Postgres error 23505). No lookup first, so two concurrent requests can't both pass.
   */
  async updateSteam64Id(userId: string, steam64Id: string): Promise<User | null> {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) {
      return null;
    }
    if (!user.consentGiven) {
      throw new ConflictException('Consent must be given before linking a Steam64 ID');
    }

    try {
      // Only for a user who has consented (checked again in the WHERE, in case consent
      // was withdrawn between the read above and this write).
      const result = await this.users.update({ id: userId, consentGiven: true }, { steam64Id });
      if (result.affected === 0) {
        throw new ConflictException('Consent must be given before linking a Steam64 ID');
      }
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This Steam64 ID is already linked to another account');
      }
      throw error;
    }
    return this.users.findOneBy({ id: userId });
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
