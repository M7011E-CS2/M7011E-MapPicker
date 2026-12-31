import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** GET /players/:steam64Id/history?from=&to= */
export class HistoryQueryDto {
  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Only snapshots at or after this time' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Only snapshots at or before this time' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}

/** GET /players/:steam64Id/demos?limit= */
export class DemosQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

/** GET /players/:steam64Id/matches?map=&limit=&offset= */
export class MatchesQueryDto {
  @ApiPropertyOptional({ example: 'de_inferno', description: 'Only matches on this map' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  map?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit: number = 50;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100000,
    default: 0,
    description: 'Skip this many matches first (newest first), to page through older ones',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  offset: number = 0;
}
