import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module.js';
import { SuggestionsModule } from '../suggestions/suggestions.module.js';
import { PlayerProfileUpdatedListener } from './player-profile-updated.listener.js';
import { TeammatesImportedListener } from './teammates-imported.listener.js';
import { UserDeletedListener } from './user-deleted.listener.js';

/** Incoming events: player.profile_updated, user.deleted → MembersService; teammates.imported → SuggestionsService. */
@Module({
  imports: [MembersModule, SuggestionsModule],
  providers: [PlayerProfileUpdatedListener, UserDeletedListener, TeammatesImportedListener],
})
export class EventsModule {}
