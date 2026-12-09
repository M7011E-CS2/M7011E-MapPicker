import { Module } from '@nestjs/common';
import { StatsModule } from '../stats/stats.module.js';
import { MatchesImportedListener } from './matches-imported.listener.js';
import { ProfileImportedListener } from './profile-imported.listener.js';
import { UserDeletedListener } from './user-deleted.listener.js';

/** Incoming events: profile.imported, matches.imported, user.deleted → StatsService. */
@Module({
  imports: [StatsModule],
  providers: [ProfileImportedListener, MatchesImportedListener, UserDeletedListener],
})
export class EventsModule {}
