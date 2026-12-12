import { Column, Entity, PrimaryColumn } from 'typeorm';
import { numericTransformer } from './numeric.transformer.js';

/**
 * Maps to `profile_snapshots` (migrations AddDetailedStats and KeyStatsOnSteam64Id): one row per
 * profile.imported event, so ranks and ratings can be shown over time. Values are Leetify's own.
 */
@Entity('profile_snapshots')
export class ProfileSnapshot {
  /** The event's eventId: the same event delivered twice adds no second row. */
  @PrimaryColumn({ name: 'event_id', type: 'varchar', length: 64 })
  eventId: string;

  /** The player's Steam64 ID (17 digits, kept as a string: too long for an exact JS number). */
  @Column({ name: 'steam64_id', type: 'varchar', length: 17 })
  steam64Id: string;

  /** The event's occurredAt: when Leetify reported these values. */
  @Column({ name: 'taken_at', type: 'timestamptz' })
  takenAt: Date;

  @Column({ type: 'numeric', precision: 5, scale: 4, transformer: numericTransformer })
  winrate: number;

  @Column({ name: 'total_matches', type: 'integer' })
  totalMatches: number;

  @Column({ name: 'rank_premier', type: 'integer', nullable: true })
  rankPremier: number | null;

  @Column({ name: 'rank_faceit', type: 'smallint', nullable: true })
  rankFaceit: number | null;

  @Column({ name: 'rank_faceit_elo', type: 'integer', nullable: true })
  rankFaceitElo: number | null;

  @Column({ name: 'rank_leetify', type: 'numeric', nullable: true, transformer: numericTransformer })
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
}
