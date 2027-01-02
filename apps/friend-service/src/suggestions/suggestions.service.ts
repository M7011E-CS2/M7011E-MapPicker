import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { TeammatesImportedEvent } from 'contracts';
import { DataSource } from 'typeorm';
import type { RequestResultResponse } from '../friendships/dto/request-result.response.js';
import { FriendshipsService } from '../friendships/friendships.service.js';
import { Member } from '../members/member.entity.js';
import { MembersService } from '../members/members.service.js';
import type { SuggestionResponse } from './dto/suggestion.response.js';
import { Teammate } from './teammate.entity.js';

/**
 * Suggest someone only after this many matches together. One or two can be strangers from
 * matchmaking; three is more likely someone you chose to play with.
 */
const MIN_MATCHES_TOGETHER = 3;

/** Suggests friends: other members the caller has played with, when both have `discoverable` on. */
@Injectable()
export class SuggestionsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly members: MembersService,
    private readonly friendships: FriendshipsService,
  ) {}

  /**
   * Handles teammates.imported: makes the member's rows match the list, in one transaction.
   * Returns false if the sender is not a member, or has another Steam64 ID by now.
   */
  async replaceTeammates(event: TeammatesImportedEvent): Promise<boolean> {
    // A Map, because Postgres refuses to update the same row twice in one INSERT.
    const matchesById = new Map(event.teammates.map((t) => [t.steam64Id, t.matches]));
    const steam64Ids = [...matchesById.keys()];

    return this.dataSource.transaction(async (manager) => {
      await this.members.lockMembers(manager);
      const sender = await manager.findOneBy(Member, { userId: event.userId });
      if (sender?.steam64Id !== event.steam64Id) return false;

      // The JOIN keeps only teammates who are members. The others are never stored.
      // `hidden` is left out of the update, so a hidden person stays hidden.
      await manager.query(
        `INSERT INTO teammates (user_id, teammate_id, matches)
         SELECT $1, m.user_id, list.matches
         FROM unnest($2::text[], $3::int[]) AS list (steam64_id, matches)
         JOIN members m ON m.steam64_id = list.steam64_id
         WHERE m.user_id <> $1
         ON CONFLICT (user_id, teammate_id) DO UPDATE SET matches = EXCLUDED.matches`,
        [sender.userId, steam64Ids, [...matchesById.values()]],
      );
      // Not in the list any more. Hidden rows stay: without them, the person would be suggested again.
      await manager.query(
        `DELETE FROM teammates t
         USING members m
         WHERE t.user_id = $1 AND m.user_id = t.teammate_id AND NOT t.hidden AND m.steam64_id <> ALL ($2::text[])`,
        [sender.userId, steam64Ids],
      );
      return true;
    });
  }

  /** The caller's suggestions, most matches first. */
  async list(callerId: string): Promise<SuggestionResponse[]> {
    await this.members.getOrThrow(callerId);
    return this.findSuggestions(callerId);
  }

  /** Sends a request to someone the caller has as a suggestion. They don't need the friend code. */
  async sendRequest(callerId: string, suggestedId: string): Promise<RequestResultResponse> {
    const suggestion = await this.getSuggestionOrThrow(callerId, suggestedId);
    return this.friendships.sendRequest(callerId, suggestion.userId);
  }

  /** Hides a suggestion for good. The other person is not told. */
  async hide(callerId: string, suggestedId: string): Promise<void> {
    const suggestion = await this.getSuggestionOrThrow(callerId, suggestedId);
    await this.dataSource.manager.update(
      Teammate,
      { userId: callerId, teammateId: suggestion.userId },
      { hidden: true },
    );
  }

  /** Without this check, anyone with a user id could send a request without knowing the friend code. */
  private async getSuggestionOrThrow(callerId: string, suggestedId: string): Promise<SuggestionResponse> {
    await this.members.getOrThrow(callerId);
    const [suggestion] = await this.findSuggestions(callerId, suggestedId);
    if (!suggestion) throw new NotFoundException('Not one of your suggestions');
    return suggestion;
  }

  /**
   * The only place that decides who is a suggestion (docs/api/friend-service.md): enough matches, both
   * discoverable, not hidden, and no request or friendship between the two.
   * With `onlyUserId`, looks only at that person.
   */
  private async findSuggestions(callerId: string, onlyUserId: string | null = null): Promise<SuggestionResponse[]> {
    return this.dataSource.manager.query(
      `SELECT other.user_id AS "userId", other.display_name AS "displayName", t.matches
       FROM teammates t
       JOIN members me ON me.user_id = t.user_id
       JOIN members other ON other.user_id = t.teammate_id
       WHERE t.user_id = $1
         AND ($2::uuid IS NULL OR t.teammate_id = $2)
         AND t.matches >= $3
         AND NOT t.hidden
         AND me.discoverable
         AND other.discoverable
         AND NOT EXISTS (
           SELECT 1 FROM friendships f
           WHERE f.user_a = LEAST(t.user_id, t.teammate_id) AND f.user_b = GREATEST(t.user_id, t.teammate_id)
         )
       ORDER BY t.matches DESC, other.user_id`,
      [callerId, onlyUserId, MIN_MATCHES_TOGETHER],
    );
  }
}
