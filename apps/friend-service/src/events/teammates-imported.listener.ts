import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { SuggestionsService } from '../suggestions/suggestions.service.js';
import { isTeammatesImported } from './event-validation.js';

/**
 * Handles `teammates.imported` (from leetify-service): replaces the member's teammate counts.
 * Most people in the list don't use MapPick and never agreed to anything: only members are stored,
 * and the others are never logged (GDPR).
 *
 * - success          → store the members in the list, then ack (return)
 * - sender unknown   → ack, nothing is stored (not a member, or they have changed their Steam64 ID)
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue (one transaction: nothing is half-stored)
 *
 * Idempotent: the event carries the full list, so the same event twice gives the same rows.
 */
@Injectable()
export class TeammatesImportedListener {
  private readonly logger = new Logger(TeammatesImportedListener.name);

  constructor(private readonly suggestions: SuggestionsService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.TeammatesImported,
    queue: 'friend-service.teammates-imported',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isTeammatesImported(event)) {
      this.logger.warn(`Invalid teammates.imported message (event ${(event as { eventId?: string } | null)?.eventId}), dead-lettering`);
      return new Nack(false);
    }
    const stored = await this.suggestions.replaceTeammates(event);
    this.logger.log(`teammates.imported ${event.eventId}: ${stored ? 'handled' : 'sender is not a member with this ID, skipped'}`);
  }
}
