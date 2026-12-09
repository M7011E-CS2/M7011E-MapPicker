import { Module } from '@nestjs/common';

/**
 * Read model of each player's wins/losses per map, kept in Redis.
 *
 * TODO:
 * - consume the stats event from stats-service (payload type in packages/contracts)
 * - store it in Redis, overwriting by userId (idempotent)
 * - handle user.deleted (GDPR): delete the player's stats
 * - export a service that returns stats for a list of userIds
 */
@Module({})
export class PlayerStatsModule {}
