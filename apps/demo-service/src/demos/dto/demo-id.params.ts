import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** The `:id` path parameter of /api/demos/:id routes. Not a UUID v4 → 400 (before any database call). */
export class DemoIdParams {
  @ApiProperty({ format: 'uuid', example: '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a', description: 'The demo id from POST /api/demos' })
  @IsUUID('4')
  id: string;
}
