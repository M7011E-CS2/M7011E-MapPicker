import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsInt, IsOptional, Max, Min } from 'class-validator';
import { MAX_DEMO_BYTES, MIN_DEMO_BYTES } from '../demo-file.js';

/** POST /api/demos: the file the browser is about to upload. */
export class CreateDemoDto {
  @ApiProperty({
    example: 157_286_400,
    minimum: MIN_DEMO_BYTES,
    maximum: MAX_DEMO_BYTES,
    description: 'Exact file size in bytes. The upload link only accepts a file of exactly this size.',
  })
  @IsInt()
  @Min(MIN_DEMO_BYTES)
  @Max(MAX_DEMO_BYTES)
  size: number;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    example: '2026-12-20T19:30:00.000Z',
    description:
      "When the match was played (the file's modification time). Ignored when it is more than 5 minutes in the future or more than 365 days ago.",
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  playedAt?: string;
}
