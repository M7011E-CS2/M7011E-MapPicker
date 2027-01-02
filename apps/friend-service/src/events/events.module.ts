import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module.js';
import { PlayerProfileUpdatedListener } from './player-profile-updated.listener.js';
import { UserDeletedListener } from './user-deleted.listener.js';

/** Incoming events: player.profile_updated, user.deleted → MembersService. */
@Module({
  imports: [MembersModule],
  providers: [PlayerProfileUpdatedListener, UserDeletedListener],
})
export class EventsModule {}
