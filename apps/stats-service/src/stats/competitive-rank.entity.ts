import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Maps to `player_competitive_ranks` (migrations/1765281600000-AddDetailedStats.ts):
 * the player's CS2 Competitive rank on each map, as Leetify reports it.
 * Replaced as a whole whenever a newer profile is stored; deleted with the profile (FK cascade).
 */
@Entity('player_competitive_ranks')
export class CompetitiveRank {
  /** Keycloak `sub`. */
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  @PrimaryColumn({ name: 'map_name', type: 'varchar', length: 32 })
  mapName: string;

  @Column({ type: 'smallint' })
  rank: number;
}
