import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Matches } from 'class-validator';
import { FRIEND_CODE, normalizeFriendCode } from '../../members/friend-code.js';

/** Body of POST /requests. */
export class SendRequestDto {
  @ApiProperty({ example: '7K4Q-92XD', description: 'The dash and the case do not matter' })
  // Runs before the checks below, so the controller gets the code as it is stored.
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? normalizeFriendCode(value) : value))
  @IsString()
  @Matches(FRIEND_CODE, { message: 'friendCode must look like XXXX-XXXX' })
  friendCode: string;
}
