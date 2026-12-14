import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/** Body of PUT /users/me/consent. */
export class UpdateConsentDto {
  @ApiProperty({ example: true, description: 'Whether the user consents to MapPick processing their data' })
  @IsBoolean() // "true" (a string) or 1 is rejected with 400
  consentGiven: boolean;
}
