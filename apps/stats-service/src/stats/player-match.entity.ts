import type { MatchOutcome } from 'contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';
import { numericTransformer } from './numeric.transformer.js';

/**
 * Maps to `player_matches` (migrations CreateStats, AddDetailedStats and KeyStatsOnSteam64Id).
 * One row per (player, match), from the player's point of view.
 */
@Entity('player_matches')
export class PlayerMatch {
  /** The player's Steam64 ID (17 digits, kept as a string: too long for an exact JS number). */
  @PrimaryColumn({ name: 'steam64_id', type: 'varchar', length: 17 })
  steam64Id: string;

  /** Leetify's match id. */
  @PrimaryColumn({ name: 'match_id', type: 'varchar', length: 64 })
  matchId: string;

  @Column({ name: 'finished_at', type: 'timestamptz' })
  finishedAt: Date;

  @Column({ name: 'map_name', type: 'varchar', length: 32 })
  mapName: string;

  @Column({ name: 'data_source', type: 'varchar', length: 32 })
  dataSource: string;

  @Column({ type: 'varchar', length: 4 })
  outcome: MatchOutcome;

  @Column({ name: 'rounds_won', type: 'smallint' })
  roundsWon: number;

  @Column({ name: 'rounds_lost', type: 'smallint' })
  roundsLost: number;

  @Column({ type: 'smallint' })
  kills: number;

  @Column({ type: 'smallint' })
  deaths: number;

  /** Leetify's rating for this match, as-is. */
  @Column({ name: 'leetify_rating', type: 'numeric', precision: 6, scale: 4, transformer: numericTransformer })
  leetifyRating: number;

  // Per-match performance, as Leetify sent it. null for matches imported before these existed.
  @Column({ name: 'assists', type: 'smallint', nullable: true })
  assists: number | null;

  @Column({ name: 'headshot_kills', type: 'smallint', nullable: true })
  headshotKills: number | null;

  @Column({ name: 'total_damage', type: 'integer', nullable: true })
  totalDamage: number | null;

  /** Leetify's dpr, as-is. */
  @Column({ name: 'damage_per_round', type: 'numeric', nullable: true, transformer: numericTransformer })
  damagePerRound: number | null;

  @Column({ name: 'rounds_survived', type: 'smallint', nullable: true })
  roundsSurvived: number | null;

  @Column({ name: 'mvps', type: 'smallint', nullable: true })
  mvps: number | null;

  /** Rounds with exactly 3 kills. */
  @Column({ name: 'multi3k', type: 'smallint', nullable: true })
  multi3k: number | null;

  @Column({ name: 'multi4k', type: 'smallint', nullable: true })
  multi4k: number | null;

  @Column({ name: 'multi5k', type: 'smallint', nullable: true })
  multi5k: number | null;

  /** Leetify's rating on the CT side, as-is. */
  @Column({ name: 'ct_leetify_rating', type: 'numeric', nullable: true, transformer: numericTransformer })
  ctLeetifyRating: number | null;

  @Column({ name: 't_leetify_rating', type: 'numeric', nullable: true, transformer: numericTransformer })
  tLeetifyRating: number | null;
}
