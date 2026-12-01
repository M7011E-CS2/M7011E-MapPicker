import { MessageHandlerErrorBehavior, RabbitMQModule } from '@golevelup/nestjs-rabbitmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEAD_LETTER_EXCHANGE, DEAD_LETTER_QUEUE, EXCHANGE } from 'contracts';
import { UserDeletedListener } from './user-deleted.listener.js';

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
          { name: DEAD_LETTER_QUEUE, exchange: DEAD_LETTER_EXCHANGE,
            routingKey: '#', options: { durable: true } },
        ],
        defaultSubscribeErrorBehavior: MessageHandlerErrorBehavior.NACK,
        connectionInitOptions: { wait: false },
      }),
    }),
  ],
  providers: [UserDeletedListener],
  exports: [RabbitMQModule],
})
export class MessagingModule {}