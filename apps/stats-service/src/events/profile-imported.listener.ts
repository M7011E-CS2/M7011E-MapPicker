import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { StatsService } from '../stats/stats.service.js';
import { isProfileImported } from './event-validation.js';

/**
 * Handles `profile.imported` (from leetify-service): store the player's Leetify profile (upsert by steam64Id).
 *
 * - success            → upsert, then ack (return)
 * - older than stored  → ack, nothing changes (out-of-order delivery)
 * - invalid message    → Nack(false): straight to the dead-letter queue (also: no valid steam64Id)
 * - database error     → throw → nack → dead-letter queue
 *
 * Idempotent: the same event twice writes the same row (AGENTS.md rule 5).
 */
@Injectable()
export class ProfileImportedListener {
  private readonly logger = new Logger(ProfileImportedListener.name);

  constructor(private readonly stats: StatsService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.ProfileImported,
    queue: 'stats-service.profile-imported',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isProfileImported(event)) {
      this.logger.warn(`Invalid profile.imported message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    const updated = await this.stats.upsertProfile(event);
    this.logger.log(`profile.imported ${event.eventId}: ${updated ? 'stored' : 'older than stored, skipped'}`);
  }
}
