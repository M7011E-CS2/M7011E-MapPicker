import { Module } from '@nestjs/common';
import { OutboxRelayJob } from './outbox-relay.job.js';
import { OutboxService } from './outbox.service.js';

/** Events to publish: OutboxService writes them, OutboxRelayJob sends them (MessagingModule is global). */
@Module({
  providers: [OutboxService, OutboxRelayJob],
  exports: [OutboxService],
})
export class OutboxModule {}
