import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events, type UserDeletedEvent } from 'contracts';
import { StatsService } from '../stats/stats.service.js';
import { isUserId } from './event-validation.js';

/**
 * Handles `user.deleted` (GDPR, AGENTS.md rule 10): delete the user's profile and matches.
 *
 * - success          → delete, then ack (return). Deleting a user with no data is fine too.
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue, so the deletion is not lost
 */
@Injectable()
export class UserDeletedListener {
  private readonly logger = new Logger(UserDeletedListener.name);

  constructor(private readonly stats: StatsService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.UserDeleted,
    queue: 'stats-service.user-deleted',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  async handle(event: UserDeletedEvent): Promise<Nack | void> {
    if (!isUserId(event?.userId)) {
      this.logger.warn(`Invalid user.deleted message (event ${event?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    await this.stats.deleteUser(event.userId);
    this.logger.log(`user.deleted ${event.eventId}: stats deleted`); // no user ID in logs
  }
}
