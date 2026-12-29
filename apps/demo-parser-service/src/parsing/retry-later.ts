import type { MessageErrorHandler } from '@golevelup/nestjs-rabbitmq';

/** Pause before a message is offered again, so a short outage doesn't use up all attempts at once. */
export const RETRY_DELAY_MS = 15_000;

/**
 * Puts a message back in the queue after RETRY_DELAY_MS. The queue counts the attempts
 * (x-delivery-limit) and dead-letters the message when they are used up.
 *
 * It must be `reject`, not `nack`: on a quorum queue RabbitMQ 4.4 does not count a nack with requeue
 * as a failed delivery, so the message would come back forever.
 */
export const retryLater: MessageErrorHandler = async (channel, message) => {
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  try {
    for (const m of Array.isArray(message) ? message : [message]) channel.reject(m, true);
  } catch {
    // The connection was lost while waiting: RabbitMQ has already put the message back itself.
  }
};
