import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { DemosService } from '../demos/demos.service.js';
import { eventIdOf, isDemoParsed } from './event-validation.js';

/**
 * Handles `demo.parsed` (from demo-parser-service): QUEUED/PROCESSING → PARSED with job_ms,
 * then the file is deleted. The stats themselves are for stats-service, not stored here.
 *
 * - success          → update, delete the file, publish demo.status_changed, then ack
 * - late / duplicate → ack, nothing changes (already PARSED/FAILED, or the row was deleted)
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue
 */
@Injectable()
export class DemoParsedListener {
  private readonly logger = new Logger(DemoParsedListener.name);

  constructor(private readonly demos: DemosService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.DemoParsed,
    queue: 'demo-service.demo-parsed',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isDemoParsed(event)) {
      this.logger.warn(`Invalid demo.parsed message (event ${eventIdOf(event)}), dead-lettering`);
      return new Nack(false);
    }
    const changed = await this.demos.markParsed(event.demoId, event.jobMs);
    this.logger.log(`demo.parsed for demo ${event.demoId}: ${changed ? 'PARSED' : 'already finished, skipped'}`);
  }
}
