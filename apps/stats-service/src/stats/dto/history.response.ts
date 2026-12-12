import { ApiProperty } from '@nestjs/swagger';
import { SkillRatingsResponse } from './profile.response.js';

/** Ranks at one point in time (the per-map Competitive ranks are only kept for the latest profile). */
export class SnapshotRanksResponse {
  @ApiProperty({ type: Number, nullable: true, example: 26235 })
  premier: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 10 })
  faceit: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 3555 })
  faceitElo: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 2.68 })
  leetify: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 18 })
  wingman: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 12000 })
  renown: number | null;
}

/** One element of GET /players/:steam64Id/history: the profile as Leetify reported it at `takenAt`. */
export class SnapshotResponse {
  @ApiProperty({ type: String, format: 'date-time', example: '2026-12-08T12:00:00.000Z' })
  takenAt: Date;

  @ApiProperty({ example: 0.4333 })
  winrate: number;

  @ApiProperty({ example: 3662 })
  totalMatches: number;

  @ApiProperty({ type: SnapshotRanksResponse })
  ranks: SnapshotRanksResponse;

  @ApiProperty({ type: SkillRatingsResponse })
  skillRatings: SkillRatingsResponse;
}
