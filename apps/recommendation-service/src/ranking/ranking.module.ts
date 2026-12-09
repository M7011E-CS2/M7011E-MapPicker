import { Module } from '@nestjs/common';

/**
 * Ranks maps for a set of players.
 *
 * TODO:
 * - export a service with the ranking function: players' per-map stats in, ranked maps out
 * - keep it pure (no Redis, no RabbitMQ) so it is easy to unit test
 */
@Module({})
export class RankingModule {}
