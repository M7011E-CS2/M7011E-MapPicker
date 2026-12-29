import { Module } from '@nestjs/common';
import { StatsModule } from '../stats/stats.module.js';
import { DemoParsedListener } from './demo-parsed.listener.js';
import { MatchesImportedListener } from './matches-imported.listener.js';
import { ProfileImportedListener } from './profile-imported.listener.js';
import { PlayerLinkedListener } from './player-linked.listener.js';
import { PlayerUnlinkedListener } from './player-unlinked.listener.js';

/** Incoming events: profile.imported, matches.imported, demo.parsed, player.linked, player.unlinked → StatsService. */
@Module({
  imports: [StatsModule],
  providers: [
    ProfileImportedListener,
    MatchesImportedListener,
    DemoParsedListener,
    PlayerLinkedListener,
    PlayerUnlinkedListener,
  ],
})
export class EventsModule {}
