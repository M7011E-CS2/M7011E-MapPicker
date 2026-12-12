import { ApiProperty } from '@nestjs/swagger';

/**
 * One element of GET /players/:steam64Id/matches. Every value is Leetify's own, per match, as-is
 * (ratings are never averaged: Leetify's guidelines forbid recalculating them).
 * The detail fields are null for matches imported before they were stored.
 */
export class MatchResponse {
  @ApiProperty({ example: '6b3c0f6e-8a1f-4d1e-9a39-0d5e1c2b7a11' })
  matchId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  finishedAt: Date;

  @ApiProperty({ example: 'de_inferno' })
  mapName: string;

  @ApiProperty({ example: 'matchmaking' })
  dataSource: string;

  @ApiProperty({ enum: ['win', 'loss', 'tie'] })
  outcome: string;

  @ApiProperty({ example: 13 })
  roundsWon: number;

  @ApiProperty({ example: 7 })
  roundsLost: number;

  @ApiProperty({ example: 24 })
  kills: number;

  @ApiProperty({ example: 15 })
  deaths: number;

  @ApiProperty({ example: 0.0712, description: "Leetify's rating for this match" })
  leetifyRating: number;

  @ApiProperty({ type: Number, nullable: true, example: 0.081, description: "Leetify's rating on the CT side" })
  ctLeetifyRating: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 0.062, description: "Leetify's rating on the T side" })
  tLeetifyRating: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 6 })
  assists: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 11 })
  headshotKills: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 2410 })
  totalDamage: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 120.5, description: "Leetify's damage per round" })
  damagePerRound: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 9 })
  roundsSurvived: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 4 })
  mvps: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 2, description: 'Rounds with exactly 3 kills' })
  multi3k: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 1 })
  multi4k: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 0 })
  multi5k: number | null;
}
