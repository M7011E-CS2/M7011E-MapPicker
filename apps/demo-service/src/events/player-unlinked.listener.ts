import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { DemosService } from '../demos/demos.service.js';
import { eventIdOf, isPlayerUnlinked } from './event-validation.js';

/**
 * Handles `player.unlinked` (from user-service; GDPR, AGENTS.md rule 10): no account is linked to
 * this Steam64 ID any more, so delete all of the player's demo rows and files.
 *
 * demo-service stores no user ids (only the Steam64 ID), so like stats-service it listens to this
 * event and not to `user.deleted`.
 *
 * - success          → delete rows and files, then ack. An unknown player is fine too.
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database / storage error → throw → nack → dead-letter queue, so the deletion is not lost
 *
 * Idempotent: deleting twice leaves the same (empty) state.
 */
@Injectable()
export class PlayerUnlinkedListener {
  private readonly logger = new Logger(PlayerUnlinkedListener.name);

  constructor(private readonly demos: DemosService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.PlayerUnlinked,
    queue: 'demo-service.player-unlinked',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isPlayerUnlinked(event)) {
      this.logger.warn(`Invalid player.unlinked message (event ${eventIdOf(event)}), dead-lettering`);
      return new Nack(false);
    }
    const deleted = await this.demos.deletePlayer(event.steam64Id);
    this.logger.log(`player.unlinked ${event.eventId}: ${deleted} demo(s) deleted`); // no Steam64 ID in logs
  }
}
