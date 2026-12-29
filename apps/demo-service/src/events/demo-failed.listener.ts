import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { DemosService } from '../demos/demos.service.js';
import { eventIdOf, isDemoFailed } from './event-validation.js';

/**
 * Handles `demo.failed` (from demo-parser-service): QUEUED/PROCESSING → FAILED with the reason code
 * and job_ms, then the file is deleted.
 *
 * - success          → update, delete the file, publish demo.status_changed, then ack
 * - late / duplicate → ack, nothing changes
 * - invalid message  → Nack(false): straight to the dead-letter queue (also: unknown reason code)
 * - database error   → throw → nack → dead-letter queue
 */
@Injectable()
export class DemoFailedListener {
  private readonly logger = new Logger(DemoFailedListener.name);

  constructor(private readonly demos: DemosService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.DemoFailed,
    queue: 'demo-service.demo-failed',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isDemoFailed(event)) {
      this.logger.warn(`Invalid demo.failed message (event ${eventIdOf(event)}), dead-lettering`);
      return new Nack(false);
    }
    const changed = await this.demos.markFailed(event.demoId, event.reason, event.jobMs);
    this.logger.log(`demo.failed for demo ${event.demoId}: ${changed ? `FAILED (${event.reason})` : 'already finished, skipped'}`);
  }
}
