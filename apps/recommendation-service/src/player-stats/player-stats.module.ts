import { Module } from '@nestjs/common';
import { PlayerStatsListener } from './player-stats.listener.js';
import { PlayerStatsStore } from './player-stats.store.js';

/**
 * Redis copy of each player's wins/losses per map, fed by events from stats-service:
 * - map_winrate.updated → store the newest snapshot
 * - player.unlinked     → delete the player's copy (GDPR)
 *
 * Other modules (ranking, lobby) read it through PlayerStatsStore.getMany().
 * (REDIS_CLIENT comes from the global RedisModule, AmqpConnection from MessagingModule.)
 */
@Module({
  providers: [PlayerStatsStore, PlayerStatsListener],
  exports: [PlayerStatsStore],
})
export class PlayerStatsModule {}
