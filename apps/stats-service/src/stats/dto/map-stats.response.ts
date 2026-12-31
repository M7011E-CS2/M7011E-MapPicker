import { ApiProperty } from '@nestjs/swagger';

/** One element of GET /players/:steam64Id/maps: the player's totals on one map, from their imported matches. */
export class MapStatsResponse {
  @ApiProperty({ example: 'de_inferno' })
  mapName: string;

  @ApiProperty({ example: 12 })
  matches: number;

  @ApiProperty({ example: 7 })
  wins: number;

  @ApiProperty({ example: 4 })
  losses: number;

  @ApiProperty({ example: 1 })
  ties: number;

  @ApiProperty({
    example: 0.5833,
    description: 'wins / matches, computed by MapPick from the imported match outcomes (not a Leetify score)',
  })
  winrate: number;

  @ApiProperty({ example: 210 })
  kills: number;

  @ApiProperty({ example: 180 })
  deaths: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 0.48,
    description:
      'Headshot kills / kills (0–1), computed by MapPick from raw counts. Only matches with headshot data count; null if none have it',
  })
  headshotPercentage: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 84.2,
    description:
      'Total damage / rounds played, computed by MapPick from raw counts. Only matches with damage data count; null if none have it',
  })
  averageDamagePerRound: number | null;

  @ApiProperty({ example: 274, description: 'Rounds played on this map, summed over the matches' })
  rounds: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 0.0342,
    description:
      "The player's average Leetify Rating on this map, on Leetify's raw scale. Calculated by MapPick from the " +
      "player's match ratings, weighted by rounds played; not a score from Leetify. null if the matches have no rounds",
  })
  averageLeetifyRating: number | null;

  @ApiProperty({ example: 3, description: 'Rounds with exactly 3 kills, summed over the matches' })
  multi3k: number;

  @ApiProperty({ example: 1 })
  multi4k: number;

  @ApiProperty({ example: 0 })
  multi5k: number;

  @ApiProperty({ type: String, format: 'date-time' })
  lastPlayedAt: Date;
}
