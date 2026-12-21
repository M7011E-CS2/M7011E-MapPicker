import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_DEMO_BYTES, MIN_DEMO_BYTES } from '../demo-file.js';

/** POST /api/demos: the size of the file the browser is about to upload. */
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
}
