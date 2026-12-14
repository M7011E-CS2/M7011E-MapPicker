import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import type { OnboardingStep } from './dto/profile.response.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async findById(userId: string): Promise<User | null> {
    return this.users.findOneBy({ id: userId });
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
