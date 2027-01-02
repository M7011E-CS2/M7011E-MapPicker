import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/** Body of PATCH /me. */
export class UpdateMemberDto {
  @ApiProperty({ example: true, description: 'Let people I have played with find me' })
  @IsBoolean() // "true" (a string) or 1 is rejected with 400
  discoverable: boolean;
}
