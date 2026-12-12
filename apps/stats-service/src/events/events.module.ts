import { Module } from '@nestjs/common';
import { StatsModule } from '../stats/stats.module.js';
import { MatchesImportedListener } from './matches-imported.listener.js';
import { ProfileImportedListener } from './profile-imported.listener.js';
import { PlayerUnlinkedListener } from './player-unlinked.listener.js';

/** Incoming events: profile.imported, matches.imported, player.unlinked → StatsService. */
@Module({
  imports: [StatsModule],
  providers: [ProfileImportedListener, MatchesImportedListener, PlayerUnlinkedListener],
})
export class EventsModule {}
