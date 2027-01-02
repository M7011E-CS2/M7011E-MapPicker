import { randomUUID } from 'node:crypto';
import { AmqpConnection, Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import {
  DEAD_LETTER_EXCHANGE,
  EXCHANGE,
  Events,
  type ImportedMatch,
  type ImportRequestedEvent,
  type MatchesImportedEvent,
  type ProfileImportedEvent,
  type TeammatesImportedEvent,
} from 'contracts';
import { LeetifyNotFoundError } from '../leetify/leetify.errors.js';
import { STEAM64_ID, toImportedMatch, toPlayerRanks, toSkillRatings, toTeammates } from '../leetify/leetify.mapper.js';
import { LeetifyService } from '../leetify/leetify.service.js';
import type { LeetifyMatch, LeetifyProfile } from '../leetify/leetify.types.js';

/**
 * Handles `import.requested`: fetch the player's Leetify profile and recent matches
 * (through the Redis cache), then publish `profile.imported`, `matches.imported` and
 * `teammates.imported` (the teammates are part of the profile response).
 *
 * Everything is fetched BEFORE anything is published, so a Leetify failure halfway never
 * leaves consumers with only half an import.
 *
 * Outcomes (manual ack, AGENTS.md rules 5–6):
 * - success                     → publish, then ack (return)
 * - invalid message             → Nack(false): straight to the dead-letter queue, retrying can't fix it
 * - player not on Leetify (404) → ack: nothing to import, retrying can't fix it
 * - no match list (404)         → publish the profile and the teammates only
 * - Leetify unavailable / other → throw → nack → dead-letter queue (the client already retried)
 *
 * Idempotent: handling the same event twice only publishes the same data again.
 * Consumers overwrite profiles and teammates, and skip matches they already stored.
 */
@Injectable()
export class ImportRequestedListener {
  private readonly logger = new Logger(ImportRequestedListener.name);

  constructor(
    private readonly leetify: LeetifyService,
    private readonly amqp: AmqpConnection,
  ) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.ImportRequested,
    queue: 'leetify-service.import-requested',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  async handle(event: ImportRequestedEvent): Promise<Nack | void> {
    // Messages come from another service: validate before trusting them.
    if (typeof event?.userId !== 'string' || !event.userId || !STEAM64_ID.test(event?.steam64Id ?? '')) {
      this.logger.warn(`Invalid import.requested message (event ${event?.eventId}), dead-lettering`);
      return new Nack(false);
    }

    let profile: LeetifyProfile;
    try {
      profile = await this.leetify.getProfile(event.steam64Id);
    } catch (error) {
      if (error instanceof LeetifyNotFoundError) {
        this.logger.warn(`Import ${event.eventId}: player not found on Leetify, skipping`);
        return; // ack
      }
      throw error; // → nack → dead-letter queue
    }
    const matches = await this.fetchMatches(event.steam64Id); // throws → nack → dead-letter queue

    const occurredAt = new Date().toISOString();
    const profileImported: ProfileImportedEvent = {
      eventId: randomUUID(),
      occurredAt,
      userId: event.userId,
      steam64Id: event.steam64Id,
      winrate: profile.winrate,
      totalMatches: profile.total_matches,
      ranks: toPlayerRanks(profile.ranks),
      skillRatings: toSkillRatings(profile.rating),
    };
    // Publish before returning: if publishing fails, the handler throws and the
    // incoming message is not acked as done.
    await this.amqp.publish(EXCHANGE, Events.ProfileImported, profileImported, { persistent: true });

    if (matches.length > 0) {
      const matchesImported: MatchesImportedEvent = {
        eventId: randomUUID(),
        occurredAt,
        userId: event.userId,
        steam64Id: event.steam64Id,
        matches,
      };
      await this.amqp.publish(EXCHANGE, Events.MatchesImported, matchesImported, { persistent: true });
    }

    // Also when the list is empty: consumers overwrite, so [] removes teammates that are out of date.
    const teammatesImported: TeammatesImportedEvent = {
      eventId: randomUUID(),
      occurredAt,
      userId: event.userId,
      steam64Id: event.steam64Id,
      teammates: toTeammates(profile.recent_teammates),
    };
    await this.amqp.publish(EXCHANGE, Events.TeammatesImported, teammatesImported, { persistent: true });
    this.logger.log(
      `Import ${event.eventId}: published the profile, ${matches.length} match(es) and ${teammatesImported.teammates.length} teammate(s)`,
    );
  }

  /**
   * The player's recent matches, mapped to our contract shape. Matches that can't be
   * described for this player (missing stats or team score) are skipped.
   * 404 = Leetify has no match list for the player → no matches, the profile is still imported.
   */
  private async fetchMatches(steam64Id: string): Promise<ImportedMatch[]> {
    let raw: LeetifyMatch[];
    try {
      raw = await this.leetify.getProfileMatches(steam64Id);
    } catch (error) {
      if (error instanceof LeetifyNotFoundError) return [];
      throw error;
    }
    return raw
      .map((match) => toImportedMatch(match, steam64Id))
      .filter((match): match is ImportedMatch => match !== null);
  }
}
