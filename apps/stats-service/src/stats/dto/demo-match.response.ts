import { ApiProperty } from '@nestjs/swagger';

/**
 * One element of GET /players/:steam64Id/demos: a match from an uploaded demo, computed by MapPick
 * (not Leetify data).
 */
export class DemoMatchResponse {
  @ApiProperty({ format: 'uuid', example: '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a' })
  demoId: string;

  @ApiProperty({ example: true, description: "false: the stats come from another player's upload of the match" })
  uploadedByPlayer: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  playedAt: Date;

  @ApiProperty({ example: 'de_inferno' })
  mapName: string;

  @ApiProperty({ enum: ['matchmaking', 'faceit', 'other'] })
  dataSource: string;

  @ApiProperty({ enum: ['win', 'loss', 'tie'] })
  outcome: string;

  @ApiProperty({ example: 13, description: 'Rounds the player played that their team won' })
  roundsWon: number;

  @ApiProperty({ example: 7, description: 'Rounds the player played that their team lost' })
  roundsLost: number;

  @ApiProperty({ example: 24 })
  kills: number;

  @ApiProperty({ example: 15 })
  deaths: number;

  @ApiProperty({ example: 6 })
  assists: number;

  @ApiProperty({ example: 11 })
  headshotKills: number;

  @ApiProperty({ example: 2010 })
  totalDamage: number;

  @ApiProperty({ example: 100.5, description: 'totalDamage / rounds played' })
  damagePerRound: number;

  @ApiProperty({ example: 9 })
  roundsSurvived: number;

  @ApiProperty({ example: 4 })
  mvps: number;

  @ApiProperty({ example: 2, description: 'Rounds with exactly 3 kills' })
  multi3k: number;

  @ApiProperty({ example: 1, description: 'Rounds with exactly 4 kills' })
  multi4k: number;

  @ApiProperty({ example: 0, description: 'Rounds with 5 kills' })
  multi5k: number;

  @ApiProperty({ example: 8 })
  ctRoundsWon: number;

  @ApiProperty({ example: 4 })
  ctRoundsLost: number;

  @ApiProperty({ example: 5 })
  tRoundsWon: number;

  @ApiProperty({ example: 3 })
  tRoundsLost: number;

  @ApiProperty({ example: 14 })
  ctKills: number;

  @ApiProperty({ example: 10 })
  tKills: number;

  @ApiProperty({ example: 4, description: 'Rounds where the player made the first kill' })
  openingKills: number;

  @ApiProperty({ example: 2, description: 'Rounds where the player was the first to be killed' })
  openingDeaths: number;

  @ApiProperty({ example: 5, description: 'Kills within 5 seconds of a teammate being killed by that enemy' })
  tradeKills: number;

  @ApiProperty({ example: 15, description: 'Rounds with a kill, an assist, survival or a traded death' })
  kastRounds: number;

  @ApiProperty({ example: 142, description: 'Damage with grenades and fire' })
  utilityDamage: number;

  @ApiProperty({ example: 2 })
  flashAssists: number;

  @ApiProperty({ example: 9 })
  enemiesFlashed: number;

  @ApiProperty({ example: 1, description: 'Rounds won as the last one alive against 1 or more enemies' })
  clutchesWon: number;
}
