import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { MembersService } from '../members/members.service.js';
import { isPlayerProfileUpdated } from './event-validation.js';

/**
 * Handles `player.profile_updated` (from user-service): keeps our copy of the name and Steam64 ID up
 * to date, or removes the member if the user withdrew consent.
 *
 * - success          → create, update or remove the member, then ack (return)
 * - not newer        → ack, nothing changes (late, or the same event twice: AGENTS.md rule 5)
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue (one transaction: nothing is half-stored)
 */
@Injectable()
export class PlayerProfileUpdatedListener {
  private readonly logger = new Logger(PlayerProfileUpdatedListener.name);

  constructor(private readonly members: MembersService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.PlayerProfileUpdated,
    queue: 'friend-service.player-profile-updated',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isPlayerProfileUpdated(event)) {
      this.logger.warn(`Invalid player.profile_updated message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    const applied = await this.members.applyProfile(event);
    // Only the event ID: no names or Steam64 IDs in logs.
    this.logger.log(`player.profile_updated ${event.eventId}: ${applied ? 'handled' : 'not newer than stored, skipped'}`);
  }
}
