import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { DemoJobService } from './demo-job.service.js';
import { eventIdOf, isDemoUploaded } from './event-validation.js';
import { retryLater } from './retry-later.js';

/** demo-service counts the consumers on this exact queue for its estimate: don't rename it. */
export const QUEUE = 'demo-parser-service.demo-uploaded';

/**
 * Handles `demo.uploaded` (from demo-service): parse the demo and publish the result.
 *
 * - success, or a bad demo   → demo.parsed / demo.failed published, then ack (return)
 * - file gone                → ack, nothing published
 * - invalid message          → Nack(false): straight to the dead-letter queue
 * - storage/RabbitMQ is down → throw → back in the queue after 15 s; after 3 deliveries it goes to
 *                              the dead-letter queue, and demo-service's stuck timeout marks the demo FAILED
 *
 * A quorum queue because only that type counts deliveries. No single-active-consumer: several pods
 * may parse at the same time, one demo each (prefetchCount in MessagingModule).
 */
@Injectable()
export class DemoUploadedListener {
  private readonly logger = new Logger(DemoUploadedListener.name);

  constructor(private readonly job: DemoJobService) {}

  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.DemoUploaded,
    queue: QUEUE,
    queueOptions: {
      durable: true,
      deadLetterExchange: DEAD_LETTER_EXCHANGE,
      // The limit counts failed deliveries before the last one: 2 = three deliveries in total.
      arguments: { 'x-queue-type': 'quorum', 'x-delivery-limit': 2 },
    },
    errorHandler: retryLater,
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handle(event: unknown): Promise<Nack | void> {
    if (!isDemoUploaded(event)) {
      this.logger.warn(`Invalid demo.uploaded message (event ${eventIdOf(event)}), dead-lettering`);
      return new Nack(false);
    }
    try {
      await this.job.run(event);
    } catch (error) {
      // Only the error's name: its message can contain the object key, which has the Steam64 ID.
      // Nest logs whatever is thrown here in full, so the original error is replaced, not rethrown.
      this.logger.warn(`Demo ${event.demoId} not handled, will be retried: ${error instanceof Error ? error.name : 'unknown error'}`);
      throw new Error('demo.uploaded not handled');
    }
  }
}
