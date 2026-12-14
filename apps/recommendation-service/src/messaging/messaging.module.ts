import { MessageHandlerErrorBehavior, RabbitMQModule } from '@golevelup/nestjs-rabbitmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEAD_LETTER_EXCHANGE, DEAD_LETTER_QUEUE, EXCHANGE } from 'contracts';

/**
 * RabbitMQ connection, same setup as the other services:
 * topic exchange `mappick.events`, plus a dead-letter exchange/queue for failed messages.
 * Listeners are registered in their feature modules (see player-stats/).
 */
@Global()
@Module({
  imports: [
    RabbitMQModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('RABBITMQ_URL'),
        exchanges: [
          { name: EXCHANGE, type: 'topic' },
          { name: DEAD_LETTER_EXCHANGE, type: 'topic' },
        ],
        queues: [
          {
            name: DEAD_LETTER_QUEUE,
            exchange: DEAD_LETTER_EXCHANGE,
            routingKey: '#',
            options: { durable: true },
          },
        ],
        // A handler that throws → nack without requeue → the message goes to the dead-letter queue.
        defaultSubscribeErrorBehavior: MessageHandlerErrorBehavior.NACK,
        // Start even if RabbitMQ is not up yet; the library keeps reconnecting.
        connectionInitOptions: { wait: false },
      }),
    }),
  ],
  exports: [RabbitMQModule],
})
export class MessagingModule {}
