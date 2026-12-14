import { ApiProperty } from '@nestjs/swagger';

/** Response of GET /users/me/steam64-id. */
export class Steam64IdResponse {
  @ApiProperty({
    example: '76561198000000000',
    nullable: true,
    type: String,
    description: 'The Steam64 ID linked to the account, or null if none is linked yet',
  })
  steam64Id: string | null;
}
