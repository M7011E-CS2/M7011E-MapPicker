import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { CodedConflictException } from '../coded-conflict.exception.js';
import { Member } from '../members/member.entity.js';
import { MembersService, notAMember } from '../members/members.service.js';
import type { FriendResponse } from './dto/friend.response.js';
import type { RequestResultResponse } from './dto/request-result.response.js';
import type { RequestsResponse } from './dto/requests.response.js';
import { Friendship, type FriendshipStatus } from './friendship.entity.js';
import { toPair } from './pair.js';

/** How many unanswered requests a member can have sent. Stops someone from sending to everyone. */
export const MAX_PENDING_SENT = 50;

/** One row of the query in findOthers. */
interface OtherMember {
  userId: string;
  displayName: string;
  steam64Id: string;
  requestedBy: string;
  createdAt: Date;
  acceptedAt: Date | null;
  matchesTogether: number | null;
}

/**
 * Friend requests and friends. Both are rows in `friendships`: a request is PENDING, friends are
 * ACCEPTED. Every method starts from the caller's user id, which comes from the token.
 */
@Injectable()
export class FriendshipsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly members: MembersService,
  ) {}

  /** The caller's friends, by display name. */
  async listFriends(callerId: string): Promise<FriendResponse[]> {
    await this.members.getOrThrow(callerId);
    const friends = await this.findOthers(callerId, 'ACCEPTED');
    return friends
      .map((f) => ({
        userId: f.userId,
        displayName: f.displayName,
        steam64Id: f.steam64Id,
        since: f.acceptedAt ?? f.createdAt, // acceptedAt is always set when the status is ACCEPTED
      }))
      // Sorted here and not in SQL: there, the order of å and a, or A and a, depends on the database's settings.
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'en'));
  }

  /** The caller's unanswered requests, newest first. */
  async listRequests(callerId: string): Promise<RequestsResponse> {
    await this.members.getOrThrow(callerId);
    const requests = await this.findOthers(callerId, 'PENDING');
    return {
      received: requests
        .filter((r) => r.requestedBy === r.userId)
        .map(({ userId, displayName, steam64Id, matchesTogether, createdAt }) => ({
          userId,
          displayName,
          steam64Id,
          matchesTogether,
          createdAt,
        })),
      // No Steam64 ID: the other person has not agreed to show it.
      sent: requests
        .filter((r) => r.requestedBy !== r.userId)
        .map(({ userId, displayName, createdAt }) => ({ userId, displayName, createdAt })),
    };
  }

  /** Sends a request to the member with this friend code (as stored: no dash). */
  async sendRequestByCode(callerId: string, friendCode: string): Promise<RequestResultResponse> {
    const caller = await this.members.getOrThrow(callerId);
    const target = await this.members.findByFriendCode(friendCode);
    if (!target) throw new NotFoundException('No member has this friend code');
    if (target.userId === caller.userId) {
      throw new CodedConflictException('OWN_CODE', 'This is your own friend code');
    }
    return this.sendRequest(caller.userId, target.userId);
  }

  /**
   * Sends a request, or accepts the one the other person has already sent. One transaction.
   *
   * It locks the caller's row, so the caller's own requests are handled one at a time and can't
   * pass the limit together. FOR NO KEY UPDATE and not FOR UPDATE: the foreign keys of the insert
   * need the other person's row, and with FOR UPDATE two people sending to each other at the same
   * time would wait for each other forever.
   */
  async sendRequest(callerId: string, targetId: string): Promise<RequestResultResponse> {
    return this.dataSource.transaction(async (manager) => {
      const caller = await manager.findOne(Member, {
        where: { userId: callerId },
        lock: { mode: 'for_no_key_update' },
      });
      if (!caller) throw notAMember();
      // The same lock as the foreign keys take: the other person can't be deleted before we are done.
      const target = await manager.findOne(Member, { where: { userId: targetId }, lock: { mode: 'for_key_share' } });
      if (!target) throw new NotFoundException('This person is no longer a member');

      const status = await this.insertOrAccept(manager, caller.userId, target.userId);
      return { userId: target.userId, displayName: target.displayName, status };
    });
  }

  /** Accepts a request. Only the person who did not send it can: for everyone else there is no such request. */
  async acceptRequest(callerId: string, senderId: string): Promise<void> {
    await this.members.getOrThrow(callerId);
    // One UPDATE with every condition: nothing can change between a check and the write.
    const { affected } = await this.dataSource.manager.update(
      Friendship,
      { ...toPair(callerId, senderId), status: 'PENDING', requestedBy: senderId },
      { status: 'ACCEPTED', acceptedAt: new Date() },
    );
    if (!affected) throw new NotFoundException('No request from this user');
  }

  /** Declines a request the caller got, or takes back one they sent. */
  async deleteRequest(callerId: string, otherId: string): Promise<void> {
    if (!(await this.deletePair(callerId, otherId, 'PENDING'))) {
      throw new NotFoundException('No pending request between you');
    }
  }

  async removeFriend(callerId: string, friendId: string): Promise<void> {
    if (!(await this.deletePair(callerId, friendId, 'ACCEPTED'))) {
      throw new NotFoundException('You are not friends');
    }
  }

  private async insertOrAccept(manager: EntityManager, callerId: string, targetId: string): Promise<FriendshipStatus> {
    const pair = toPair(callerId, targetId);

    // If the other person is sending to the caller right now, this waits until their row is saved.
    const inserted: unknown[] = await manager.query(
      `INSERT INTO friendships (user_a, user_b, requested_by, status) VALUES ($1, $2, $3, 'PENDING')
       ON CONFLICT DO NOTHING
       RETURNING user_a`,
      [pair.userA, pair.userB, callerId],
    );
    if (inserted.length > 0) {
      // Only new requests count, so accepting someone never fails because of the limit.
      const pending = await manager.countBy(Friendship, { requestedBy: callerId, status: 'PENDING' });
      if (pending > MAX_PENDING_SENT) {
        // Throwing rolls back the insert.
        throw new CodedConflictException('TOO_MANY_REQUESTS_SENT', `You have ${MAX_PENDING_SENT} unanswered requests`);
      }
      return 'PENDING';
    }

    // The row was already there.
    const existing = await manager.findOne(Friendship, { where: pair, lock: { mode: 'pessimistic_write' } });
    if (!existing) {
      // It was deleted (declined, taken back or removed) after our insert saw it: now there is room.
      return this.insertOrAccept(manager, callerId, targetId);
    }
    if (existing.status === 'ACCEPTED') {
      throw new CodedConflictException('ALREADY_FRIENDS', 'You are already friends');
    }
    if (existing.requestedBy === callerId) {
      throw new CodedConflictException('ALREADY_SENT', 'You have already sent this person a request');
    }
    await manager.update(Friendship, pair, { status: 'ACCEPTED', acceptedAt: new Date() });
    return 'ACCEPTED';
  }

  /** Returns false if there was no such row. */
  private async deletePair(callerId: string, otherId: string, status: FriendshipStatus): Promise<boolean> {
    await this.members.getOrThrow(callerId);
    const { affected } = await this.dataSource.manager.delete(Friendship, { ...toPair(callerId, otherId), status });
    return !!affected;
  }

  /**
   * The other person in each of the caller's rows with this status, newest first.
   * matchesTogether comes from the caller's own import; null = they are not in it (LEFT JOIN).
   */
  private async findOthers(callerId: string, status: FriendshipStatus): Promise<OtherMember[]> {
    return this.dataSource.manager.query(
      `SELECT m.user_id AS "userId", m.display_name AS "displayName", m.steam64_id AS "steam64Id",
              f.requested_by AS "requestedBy", f.created_at AS "createdAt", f.accepted_at AS "acceptedAt",
              t.matches AS "matchesTogether"
       FROM friendships f
       JOIN members m ON m.user_id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
       LEFT JOIN teammates t ON t.user_id = $1 AND t.teammate_id = m.user_id
       WHERE (f.user_a = $1 OR f.user_b = $1) AND f.status = $2
       ORDER BY f.created_at DESC`,
      [callerId, status],
    );
  }
}
