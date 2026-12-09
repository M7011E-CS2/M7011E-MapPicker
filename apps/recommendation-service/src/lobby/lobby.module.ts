import { Module } from '@nestjs/common';

/**
 * Lobbies: a group of players who want a map recommendation together.
 *
 * TODO:
 * - controller: create/join/leave a lobby, get its current ranking (JWT protected)
 * - service: lobby state in Redis with a TTL (services are stateless, AGENTS.md rule 7)
 * - gateway: WebSocket that pushes the new ranking when members or stats change
 * - imports PlayerStatsModule and RankingModule
 */
@Module({})
export class LobbyModule {}
