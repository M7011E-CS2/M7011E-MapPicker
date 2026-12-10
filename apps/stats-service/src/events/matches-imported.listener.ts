import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { StatsService } from '../stats/stats.service.js';
import { isMatchesImported } from './event-validation.js';

/**
 * Handles `matches.imported` (from leetify-service): store the user's recent matches.
 *
 * - success          → insert new matches, skip ones already stored, then ack (return)
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue (nothing is half-stored:
 *                      all matches go in with one INSERT)
 *
 * Idempotent: a match already stored is skipped (AGENTS.md rule 5).
 */
@Injectable()
export class MatchesImportedListener {
  private readonly logger = new Logger(MatchesImportedListener.name);

  constructor(private readonly stats: StatsService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.MatchesImported,
    queue: 'stats-service.matches-imported',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isMatchesImported(event)) {
      this.logger.warn(`Invalid matches.imported message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    await this.stats.addMatches(event.userId, event.matches);
    this.logger.log(`matches.imported ${event.eventId}: ${event.matches.length} match(es) received`);
  }
}
