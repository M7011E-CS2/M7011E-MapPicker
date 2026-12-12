import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { STEAM64_ID } from '../../events/event-validation.js';

/** The `:steam64Id` path parameter of every /players/:steam64Id route. Invalid → 400. */
export class PlayerParamsDto {
  @ApiProperty({
    example: '76561198034202275',
    pattern: STEAM64_ID.source,
    description: "The player's Steam64 ID (17 digits, starting with 7656119)",
  })
  @Matches(STEAM64_ID, {
    message: 'steam64Id must be a Steam64 ID (7656119 followed by 10 digits)',
  })
  steam64Id: string;
}
