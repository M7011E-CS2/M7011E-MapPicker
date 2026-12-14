import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

/** Body of PUT /users/me/steam64-id. */
export class UpdateSteam64IdDto {
  @ApiProperty({ example: '76561198000000000', description: '17 digits, starting with 7656119' })
  @IsString()
  // Every Steam64 ID of an individual account is 7656119 followed by 10 digits.
  @Matches(/^7656119\d{10}$/, { message: 'steam64Id must be 17 digits starting with 7656119' })
  steam64Id: string;
}
