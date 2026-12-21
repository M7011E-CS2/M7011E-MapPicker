import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

/** GET /api/demos?limit= */
export class ListDemosQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @Type(() => Number) // query strings are text: "20" → 20
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}
