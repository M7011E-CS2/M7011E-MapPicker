import { MessageHandlerErrorBehavior, RabbitMQModule } from '@golevelup/nestjs-rabbitmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEAD_LETTER_EXCHANGE, DEAD_LETTER_QUEUE, EXCHANGE } from 'contracts';

/**
 * RabbitMQ connection, same setup as user-service:
 * topic exchange `mappick.events`, plus a dead-letter exchange/queue for failed messages.
 * The listener is registered in its feature module (parsing/).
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
        // One demo at a time per pod: parsing takes a full CPU core and hundreds of MB. More demos at
        // once = more pods.
        prefetchCount: 1,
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
