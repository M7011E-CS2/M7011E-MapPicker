import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { MembersService } from '../members/members.service.js';
import { isUserDeleted } from './event-validation.js';

/**
 * Handles `user.deleted` (from user-service; GDPR, AGENTS.md rule 10): deletes the member with their
 * friends, requests and teammates, and remembers when, so an older profile event can't bring them back.
 *
 * - success          → delete in one transaction, then ack (return). Not a member is fine too.
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue, so the deletion is not lost
 *
 * Idempotent: deleting twice leaves the same (empty) state.
 */
@Injectable()
export class UserDeletedListener {
  private readonly logger = new Logger(UserDeletedListener.name);

  constructor(private readonly members: MembersService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.UserDeleted,
    queue: 'friend-service.user-deleted',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isUserDeleted(event)) {
      this.logger.warn(`Invalid user.deleted message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    await this.members.remove(event.userId, new Date(event.occurredAt));
    this.logger.log(`user.deleted ${event.eventId}: handled`);
  }
}
