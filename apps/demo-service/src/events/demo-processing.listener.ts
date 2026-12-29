import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { DemosService } from '../demos/demos.service.js';
import { eventIdOf, isDemoProcessing } from './event-validation.js';

/**
 * Handles `demo.processing` (from demo-parser-service): QUEUED → PROCESSING, parse_started_at = occurredAt.
 *
 * - success          → update, publish demo.status_changed, then ack (return)
 * - late / duplicate → ack, nothing changes (the status guard only moves QUEUED forward)
 * - invalid message  → Nack(false): straight to the dead-letter queue
 * - database error   → throw → nack → dead-letter queue
 */
@Injectable()
export class DemoProcessingListener {
  private readonly logger = new Logger(DemoProcessingListener.name);

  constructor(private readonly demos: DemosService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.DemoProcessing,
    queue: 'demo-service.demo-processing',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isDemoProcessing(event)) {
      this.logger.warn(`Invalid demo.processing message (event ${eventIdOf(event)}), dead-lettering`);
      return new Nack(false);
    }
    const changed = await this.demos.markProcessing(event.demoId, new Date(event.occurredAt));
    this.logger.log(`demo.processing for demo ${event.demoId}: ${changed ? 'PROCESSING' : 'not QUEUED any more, skipped'}`);
  }
}
