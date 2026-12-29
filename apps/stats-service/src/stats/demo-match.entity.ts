import type { DemoDataSource, DemoPlayerStats, MatchOutcome } from 'contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';
import { numericTransformer } from './numeric.transformer.js';

/**
 * Maps to `demo_matches` (migration AddDemoMatches). One row per (demo, player), from the player's
 * point of view. `implements DemoPlayerStats`: a stat added to the contract doesn't compile until it
 * has a column here. The meaning of each stat is documented in packages/contracts.
 */
@Entity('demo_matches')
export class DemoMatch implements DemoPlayerStats {
  @PrimaryColumn({ name: 'demo_id', type: 'uuid' })
  demoId: string;

  @PrimaryColumn({ name: 'steam64_id', type: 'varchar', length: 17 })
  steam64Id: string;

  /** false = the stats come from another player's upload. */
  @Column({ name: 'uploaded_by_player', type: 'boolean' })
  uploadedByPlayer: boolean;

  /** Identifies the match itself (SHA-256, hex). Internal: never returned by the API. */
  @Column({ name: 'match_key', type: 'char', length: 64 })
  matchKey: string;

  @Column({ name: 'played_at', type: 'timestamptz' })
  playedAt: Date;

  @Column({ name: 'map_name', type: 'varchar', length: 32 })
  mapName: string;

  @Column({ name: 'data_source', type: 'varchar', length: 16 })
  dataSource: DemoDataSource;

  @Column({ type: 'varchar', length: 4 })
  outcome: MatchOutcome;

  @Column({ name: 'rounds_won', type: 'smallint' })
  roundsWon: number;

  @Column({ name: 'rounds_lost', type: 'smallint' })
  roundsLost: number;

  @Column({ name: 'kills', type: 'smallint' })
  kills: number;

  @Column({ name: 'deaths', type: 'smallint' })
  deaths: number;

  @Column({ name: 'assists', type: 'smallint' })
  assists: number;

  @Column({ name: 'headshot_kills', type: 'smallint' })
  headshotKills: number;

  @Column({ name: 'total_damage', type: 'integer' })
  totalDamage: number;

  @Column({ name: 'damage_per_round', type: 'numeric', precision: 6, scale: 2, transformer: numericTransformer })
  damagePerRound: number;

  @Column({ name: 'rounds_survived', type: 'smallint' })
  roundsSurvived: number;

  @Column({ name: 'mvps', type: 'smallint' })
  mvps: number;

  @Column({ name: 'multi3k', type: 'smallint' })
  multi3k: number;

  @Column({ name: 'multi4k', type: 'smallint' })
  multi4k: number;

  @Column({ name: 'multi5k', type: 'smallint' })
  multi5k: number;

  @Column({ name: 'ct_rounds_won', type: 'smallint' })
  ctRoundsWon: number;

  @Column({ name: 'ct_rounds_lost', type: 'smallint' })
  ctRoundsLost: number;

  @Column({ name: 't_rounds_won', type: 'smallint' })
  tRoundsWon: number;

  @Column({ name: 't_rounds_lost', type: 'smallint' })
  tRoundsLost: number;

  @Column({ name: 'ct_kills', type: 'smallint' })
  ctKills: number;

  @Column({ name: 't_kills', type: 'smallint' })
  tKills: number;

  @Column({ name: 'opening_kills', type: 'smallint' })
  openingKills: number;

  @Column({ name: 'opening_deaths', type: 'smallint' })
  openingDeaths: number;

  @Column({ name: 'trade_kills', type: 'smallint' })
  tradeKills: number;

  @Column({ name: 'kast_rounds', type: 'smallint' })
  kastRounds: number;

  @Column({ name: 'utility_damage', type: 'integer' })
  utilityDamage: number;

  @Column({ name: 'flash_assists', type: 'smallint' })
  flashAssists: number;

  @Column({ name: 'enemies_flashed', type: 'smallint' })
  enemiesFlashed: number;

  @Column({ name: 'clutches_won', type: 'smallint' })
  clutchesWon: number;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
