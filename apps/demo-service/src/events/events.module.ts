import { Module } from '@nestjs/common';
import { DemosModule } from '../demos/demos.module.js';
import { DemoFailedListener } from './demo-failed.listener.js';
import { DemoParsedListener } from './demo-parsed.listener.js';
import { DemoProcessingListener } from './demo-processing.listener.js';
import { PlayerUnlinkedListener } from './player-unlinked.listener.js';

/** Incoming events: demo.processing, demo.parsed, demo.failed, player.unlinked → DemosService. */
@Module({
  imports: [DemosModule],
  providers: [DemoProcessingListener, DemoParsedListener, DemoFailedListener, PlayerUnlinkedListener],
})
export class EventsModule {}
