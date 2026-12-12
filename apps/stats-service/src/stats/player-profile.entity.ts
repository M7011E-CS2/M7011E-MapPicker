import { Column, Entity, PrimaryColumn } from 'typeorm';
import { numericTransformer } from './numeric.transformer.js';

/**
 * Maps to `player_profiles` (migrations CreateStats, AddDetailedStats and KeyStatsOnSteam64Id). The latest values;
 * the history is in profile_snapshots.
 * Values are Leetify's own, copied from profile.imported and never recalculated.
 */
@Entity('player_profiles')
export class PlayerProfile {
  /** The player's Steam64 ID (17 digits, kept as a string: too long for an exact JS number). */
  @PrimaryColumn({ name: 'steam64_id', type: 'varchar', length: 17 })
  steam64Id: string;

  @Column({ type: 'numeric', precision: 5, scale: 4, transformer: numericTransformer })
  winrate: number;

  @Column({ name: 'total_matches', type: 'integer' })
  totalMatches: number;

  /** null = no rank there (e.g. never played Premier). */
  @Column({ name: 'rank_premier', type: 'integer', nullable: true })
  rankPremier: number | null;

  @Column({ name: 'rank_faceit', type: 'smallint', nullable: true })
  rankFaceit: number | null;

  @Column({ name: 'rank_faceit_elo', type: 'integer', nullable: true })
  rankFaceitElo: number | null;

  @Column({ name: 'rank_leetify', type: 'numeric', precision: 6, scale: 3, nullable: true, transformer: numericTransformer })
  rankLeetify: number | null;

  @Column({ name: 'rank_wingman', type: 'smallint', nullable: true })
  rankWingman: number | null;

  @Column({ name: 'rank_renown', type: 'integer', nullable: true })
  rankRenown: number | null;

  // Leetify's skill ratings, each on Leetify's own scale (null = not sent).
  @Column({ name: 'rating_aim', type: 'numeric', nullable: true, transformer: numericTransformer })
  ratingAim: number | null;

  @Column({ name: 'rating_positioning', type: 'numeric', nullable: true, transformer: numericTransformer })
  ratingPositioning: number | null;

  @Column({ name: 'rating_utility', type: 'numeric', nullable: true, transformer: numericTransformer })
  ratingUtility: number | null;

  @Column({ name: 'rating_clutch', type: 'numeric', nullable: true, transformer: numericTransformer })
  ratingClutch: number | null;

  @Column({ name: 'rating_opening', type: 'numeric', nullable: true, transformer: numericTransformer })
  ratingOpening: number | null;

  @Column({ name: 'rating_ct_leetify', type: 'numeric', nullable: true, transformer: numericTransformer })
  ratingCtLeetify: number | null;

  @Column({ name: 'rating_t_leetify', type: 'numeric', nullable: true, transformer: numericTransformer })
  ratingTLeetify: number | null;

  /** occurredAt of the event that wrote this row: older events must not overwrite it. */
  @Column({ name: 'source_occurred_at', type: 'timestamptz' })
  sourceOccurredAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
