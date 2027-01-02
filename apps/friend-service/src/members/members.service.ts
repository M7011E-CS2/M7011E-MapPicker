import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { PlayerProfileUpdatedEvent } from 'contracts';
import { DataSource, type EntityManager, Not } from 'typeorm';
import { CodedConflictException } from '../coded-conflict.exception.js';
import { Friendship } from '../friendships/friendship.entity.js';
import { Teammate } from '../suggestions/teammate.entity.js';
import { generateFriendCode } from './friend-code.js';
import { Member } from './member.entity.js';
import { RemovedMember } from './removed-member.entity.js';

/** How many codes to try. With 31^8 possible codes, even a second try is very rare. */
const FRIEND_CODE_ATTEMPTS = 5;

/**
 * Members: users with a display name and a Steam64 ID.
 * The events from user-service create, update and remove them. Users only change `discoverable`
 * and their friend code.
 */
@Injectable()
export class MembersService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async find(userId: string): Promise<Member | null> {
    return this.dataSource.manager.findOneBy(Member, { userId });
  }

  /** `friendCode` as stored: 8 characters, no dash. */
  async findByFriendCode(friendCode: string): Promise<Member | null> {
    return this.dataSource.manager.findOneBy(Member, { friendCode });
  }

  /** The member, or 409 NOT_A_MEMBER: no display name yet, or the event has not arrived. */
  async getOrThrow(userId: string): Promise<Member> {
    const member = await this.find(userId);
    if (!member) throw notAMember();
    return member;
  }

  async setDiscoverable(userId: string, discoverable: boolean): Promise<Member> {
    await this.dataSource.manager.update(Member, { userId }, { discoverable });
    return this.getOrThrow(userId); // no row = nothing was updated either
  }

  /** Gives the member a new friend code. The old one stops working at once. */
  async renewFriendCode(userId: string): Promise<Member> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockMembers(manager);
      const member = await manager.findOneBy(Member, { userId });
      if (!member) throw notAMember();
      member.friendCode = await this.unusedFriendCode(manager);
      await manager.update(Member, { userId }, { friendCode: member.friendCode });
      return member;
    });
  }

  /**
   * Handles player.profile_updated: creates, updates or removes the member, in one transaction.
   * Returns false if the event is not newer than what we already know (late, or delivered twice).
   */
  async applyProfile(event: PlayerProfileUpdatedEvent): Promise<boolean> {
    const { userId, steam64Id, displayName } = event;
    const occurredAt = new Date(event.occurredAt);

    return this.dataSource.transaction(async (manager) => {
      await this.lockMembers(manager);

      const member = await manager.findOneBy(Member, { userId });
      const removed = await manager.findOneBy(RemovedMember, { userId });
      if (member && occurredAt <= member.profileChangedAt) return false;
      if (removed && occurredAt <= removed.removedAt) return false;

      if (steam64Id === null || displayName === null) {
        await this.removeMember(manager, userId, occurredAt);
        return true;
      }

      // user-service lets only one account link a Steam64 ID, so if another member has this one,
      // either their row or this event is out of date: the newest wins.
      const sameSteamId = await manager.findOneBy(Member, { steam64Id, userId: Not(userId) });
      if (sameSteamId) {
        if (occurredAt <= sameSteamId.profileChangedAt) return false;
        await manager.delete(Member, { userId: sameSteamId.userId });
      }

      const profile = { steam64Id, displayName, profileChangedAt: occurredAt };
      if (!member) {
        await manager.insert(Member, { userId, ...profile, friendCode: await this.unusedFriendCode(manager) });
        return true;
      }
      if (member.steam64Id !== steam64Id) {
        // Steam IDs are typed in by hand: nobody may switch identity and keep their friends.
        await this.deleteConnections(manager, userId);
      }
      await manager.update(Member, { userId }, profile); // friend code and discoverable stay
      return true;
    });
  }

  /** Handles user.deleted (GDPR, AGENTS.md rule 10). Fine if there is no member. */
  async remove(userId: string, occurredAt: Date): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockMembers(manager);
      await this.removeMember(manager, userId, occurredAt);
    });
  }

  /**
   * Deletes the member (friendships and teammates follow, ON DELETE CASCADE) and remembers when.
   * A member with a newer profile stays: the login survives an account deletion, so the user can
   * have come back before an old event was delivered a second time.
   */
  private async removeMember(manager: EntityManager, userId: string, occurredAt: Date): Promise<void> {
    await manager.query('DELETE FROM members WHERE user_id = $1 AND profile_changed_at <= $2', [userId, occurredAt]);
    await manager.query(
      `INSERT INTO removed_members (user_id, removed_at) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET removed_at = GREATEST(removed_members.removed_at, EXCLUDED.removed_at)`,
      [userId, occurredAt],
    );
  }

  /** Deletes the member's friends, requests and teammate counts, also where others have them as a teammate. */
  private async deleteConnections(manager: EntityManager, userId: string): Promise<void> {
    await manager.delete(Friendship, { userA: userId });
    await manager.delete(Friendship, { userB: userId });
    await manager.delete(Teammate, { userId });
    await manager.delete(Teammate, { teammateId: userId });
  }

  /**
   * Only one transaction at a time may change members this way; reading is not blocked.
   * Also used by the teammates import, so no member is deleted while it runs.
   * Needed because we check first and write after. Locking a row is not enough: a new member has no row
   * yet, so a deletion and an older profile event handled at the same time could both see "nothing there",
   * and the deleted user would be back. These changes are short and rare, so waiting costs little.
   */
  async lockMembers(manager: EntityManager): Promise<void> {
    await manager.query('LOCK TABLE members IN SHARE ROW EXCLUSIVE MODE');
  }

  /** Call it after lockMembers: then nobody can take the code between this check and the write. */
  private async unusedFriendCode(manager: EntityManager): Promise<string> {
    for (let attempt = 0; attempt < FRIEND_CODE_ATTEMPTS; attempt++) {
      const friendCode = generateFriendCode();
      if (!(await manager.existsBy(Member, { friendCode }))) return friendCode;
    }
    throw new Error(`No unused friend code after ${FRIEND_CODE_ATTEMPTS} attempts`);
  }
}

export function notAMember(): CodedConflictException {
  return new CodedConflictException('NOT_A_MEMBER', 'Choose a display name first. A new one can take a few seconds');
}
