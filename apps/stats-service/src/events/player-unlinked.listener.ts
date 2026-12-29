import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { StatsService } from '../stats/stats.service.js';
import { isPlayerUnlinked } from './event-validation.js';

/**
 * Handles `player.unlinked` (from user-service; GDPR, AGENTS.md rule 10): no account is linked
 * to this Steam64 ID any more, so delete the player's profile, history, ranks, matches and demo matches,
 * and remember that they are not registered (demos uploaded by others no longer store them).
 *
 * stats-service stores no user ids, so it does not listen to `user.deleted`: user-service knows
 * whether other accounts still use the Steam64 ID and sends this event only for the last one.
 *
 * - success          → delete in one transaction, then ack (return). Unknown player is fine too.
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue, so the deletion is not lost
 *
 * Idempotent: deleting twice leaves the same (empty) state.
 */
@Injectable()
export class PlayerUnlinkedListener {
  private readonly logger = new Logger(PlayerUnlinkedListener.name);

  constructor(private readonly stats: StatsService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.PlayerUnlinked,
    queue: 'stats-service.player-unlinked',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isPlayerUnlinked(event)) {
      this.logger.warn(`Invalid player.unlinked message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    await this.stats.deletePlayer(event.steam64Id, event.occurredAt);
    this.logger.log(`player.unlinked ${event.eventId}: stats deleted`); // no Steam64 ID in logs
  }
}
