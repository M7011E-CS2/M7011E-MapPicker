import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { StatsService } from '../stats/stats.service.js';
import { isPlayerLinked } from './event-validation.js';

/**
 * Handles `player.linked` (from user-service): the player linked their Steam64 ID with consent, so
 * from now on their stats are also stored from demos that other players upload.
 *
 * - success          → remember the player as registered, then ack (return)
 * - older event      → ack, nothing changes (a newer player.linked/unlinked was already handled)
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue
 */
@Injectable()
export class PlayerLinkedListener {
  private readonly logger = new Logger(PlayerLinkedListener.name);

  constructor(private readonly stats: StatsService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.PlayerLinked,
    queue: 'stats-service.player-linked',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isPlayerLinked(event)) {
      this.logger.warn(`Invalid player.linked message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    await this.stats.registerPlayer(event.steam64Id, event.occurredAt);
    this.logger.log(`player.linked ${event.eventId}: handled`); // no Steam64 ID in logs
  }
}
