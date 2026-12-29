import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { StatsService } from '../stats/stats.service.js';
import { isDemoParsed } from './event-validation.js';

/**
 * Handles `demo.parsed` (from demo-parser-service): store the match for the uploader and for every
 * other player in it who is registered. The event holds up to 10 players; the rest are dropped here
 * and never logged (GDPR: they never agreed to anything).
 *
 * - success          → insert, then ack (return)
 * - duplicate        → ack, nothing changes (same message again, or the match came from another upload)
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue (one transaction: nothing is half-stored)
 *
 * Doesn't publish map_winrate.updated: demo matches don't count in the per-map win rates, because the
 * same match may also be imported from Leetify.
 */
@Injectable()
export class DemoParsedListener {
  private readonly logger = new Logger(DemoParsedListener.name);

  constructor(private readonly stats: StatsService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.DemoParsed,
    queue: 'stats-service.demo-parsed',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isDemoParsed(event)) {
      this.logger.warn(`Invalid demo.parsed message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    const stored = await this.stats.addDemoMatch(event);
    this.logger.log(`demo.parsed for demo ${event.demoId}: stored for ${stored} player(s)`);
  }
}
