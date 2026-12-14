import { randomUUID } from 'node:crypto';
import { AmqpConnection, Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events, type MapWinrateUpdatedEvent } from 'contracts';
import { StatsService } from '../stats/stats.service.js';
import { isMatchesImported } from './event-validation.js';

/**
 * Handles `matches.imported` (from leetify-service): store the player's recent matches (keyed on steam64Id),
 * then publish `map_winrate.updated` with the player's new per-map totals (for recommendation-service).
 *
 * - success          → insert new matches, skip ones already stored, publish map_winrate.updated, then ack (return)
 * - invalid message  → Nack(false): straight to the dead-letter queue (also: no valid steam64Id)
 * - database error   → throw → nack → dead-letter queue (nothing is half-stored:
 *                      all matches go in with one INSERT)
 * - publish error    → throw → nack → dead-letter queue. The matches are already stored, so replaying
 *                      the message from the dead-letter queue skips them and publishes again.
 *
 * Idempotent: a match already stored is skipped (AGENTS.md rule 5). map_winrate.updated always carries the
 * full current totals, so publishing it twice is harmless.
 */
@Injectable()
export class MatchesImportedListener {
  private readonly logger = new Logger(MatchesImportedListener.name);

  constructor(
    private readonly stats: StatsService,
    private readonly amqp: AmqpConnection,
  ) {}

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
    await this.stats.addMatches(event.steam64Id, event.matches);
    this.logger.log(`matches.imported ${event.eventId}: ${event.matches.length} match(es) received`);

    // Only after the matches are stored, so the totals include them.
    const mapWinrateUpdated: MapWinrateUpdatedEvent = {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      steam64Id: event.steam64Id,
      maps: await this.stats.mapSnapshots(event.steam64Id),
    };
    await this.amqp.publish(EXCHANGE, Events.MapWinrateUpdated, mapWinrateUpdated, { persistent: true });
    this.logger.log(`map_winrate.updated ${mapWinrateUpdated.eventId} published (${mapWinrateUpdated.maps.length} map(s))`);
  }
}
