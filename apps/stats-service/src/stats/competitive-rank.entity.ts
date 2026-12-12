import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Maps to `player_competitive_ranks` (migrations AddDetailedStats and KeyStatsOnSteam64Id):
 * the player's CS2 Competitive rank on each map, as Leetify reports it.
 * Replaced as a whole whenever a newer profile is stored; deleted with the profile (FK cascade).
 */
@Entity('player_competitive_ranks')
export class CompetitiveRank {
  /** The player's Steam64 ID (17 digits, kept as a string: too long for an exact JS number). */
  @PrimaryColumn({ name: 'steam64_id', type: 'varchar', length: 17 })
  steam64Id: string;

  @PrimaryColumn({ name: 'map_name', type: 'varchar', length: 32 })
  mapName: string;

  @Column({ type: 'smallint' })
  rank: number;
}
