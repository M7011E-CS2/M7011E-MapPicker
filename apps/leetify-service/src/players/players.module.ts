import { Module } from '@nestjs/common';
import { LeetifyModule } from '../leetify/leetify.module.js';
import { PlayersController } from './players.controller.js';

/** TODO(demo): demo-only read endpoint, see PlayersController. Remove with it. */
@Module({
  imports: [LeetifyModule],
  controllers: [PlayersController],
})
export class PlayersModule {}
