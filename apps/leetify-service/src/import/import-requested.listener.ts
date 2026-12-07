import { randomUUID } from 'node:crypto';
import { AmqpConnection, Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import {
  DEAD_LETTER_EXCHANGE,
  EXCHANGE,
  Events,
  type ImportRequestedEvent,
  type ProfileImportedEvent,
} from 'contracts';
import { LeetifyNotFoundError } from '../leetify/leetify.errors.js';
import { toPlayerRanks } from '../leetify/leetify.mapper.js';
import { LeetifyService } from '../leetify/leetify.service.js';

/** A Steam64 ID is exactly 17 digits. */
const STEAM64_ID = /^\d{17}$/;

/**
 * Handles `import.requested`: fetch the player's Leetify profile (through the Redis cache)
 * and publish `profile.imported`.
 *
 * Outcomes (manual ack, AGENTS.md rules 5–6):
 * - success                     → publish, then ack (return)
 * - invalid message             → Nack(false): straight to the dead-letter queue, retrying can't fix it
 * - player not on Leetify (404) → ack: nothing to import, retrying can't fix it
 * - Leetify unavailable / other → throw → nack → dead-letter queue (the client already retried)
 *
 * Idempotent: handling the same event twice only publishes the same profile again,
 * and consumers of `profile.imported` overwrite by userId.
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

    let profile;
    try {
      profile = await this.leetify.getProfile(event.steam64Id);
    } catch (error) {
      if (error instanceof LeetifyNotFoundError) {
        this.logger.warn(`Import ${event.eventId}: player not found on Leetify, skipping`);
        return; // ack
      }
      throw error; // → nack → dead-letter queue
    }

    const imported: ProfileImportedEvent = {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      userId: event.userId,
      winrate: profile.winrate,
      totalMatches: profile.total_matches,
      ranks: toPlayerRanks(profile.ranks),
    };
    // Publish before returning: if publishing fails, the handler throws and the
    // incoming message is not acked as done.
    await this.amqp.publish(EXCHANGE, Events.ProfileImported, imported, { persistent: true });
    this.logger.log(`Import ${event.eventId}: published profile.imported`);
  }
}
