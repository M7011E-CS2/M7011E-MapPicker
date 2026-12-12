import { ApiProperty } from '@nestjs/swagger';

export class CompetitiveRankResponse {
  @ApiProperty({ example: 'de_inferno' })
  mapName: string;

  @ApiProperty({ example: 17, description: 'CS2 Competitive skill group on this map, as Leetify reports it' })
  rank: number;
}

export class RanksResponse {
  @ApiProperty({ type: Number, nullable: true, example: 26235, description: 'CS2 Premier rating' })
  premier: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 10, description: 'FACEIT level 1–10' })
  faceit: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 3555 })
  faceitElo: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 2.68, description: "Leetify's rating, as-is" })
  leetify: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 18 })
  wingman: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 12000 })
  renown: number | null;

  @ApiProperty({ type: [CompetitiveRankResponse], description: 'Competitive rank per map ([] = none)' })
  competitive: CompetitiveRankResponse[];
}

/** Leetify's skill ratings, each on Leetify's own scale. null = Leetify sent none. */
export class SkillRatingsResponse {
  @ApiProperty({ type: Number, nullable: true, example: 92.1 })
  aim: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 61.4 })
  positioning: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 55.2 })
  utility: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 0.14 })
  clutch: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 0.03 })
  opening: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 0.05, description: 'Leetify rating on the CT side' })
  ctLeetify: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 0.02, description: 'Leetify rating on the T side' })
  tLeetify: number | null;
}

/** GET /players/:steam64Id. All values are Leetify's own (show "Data Provided by Leetify"). */
export class ProfileResponse {
  @ApiProperty({ example: 0.4333, description: 'Overall win rate 0–1, from Leetify' })
  winrate: number;

  @ApiProperty({ example: 3662 })
  totalMatches: number;

  @ApiProperty({ type: RanksResponse })
  ranks: RanksResponse;

  @ApiProperty({ type: SkillRatingsResponse })
  skillRatings: SkillRatingsResponse;

  @ApiProperty({ type: String, format: 'date-time', description: 'When this data was imported' })
  updatedAt: Date;
}
