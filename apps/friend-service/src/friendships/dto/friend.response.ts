import { ApiProperty } from '@nestjs/swagger';

/** One of the caller's friends. */
export class FriendResponse {
  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ example: 'Elin' })
  displayName: string;

  @ApiProperty({ example: '76561198000000000', description: "For the friend's stats in stats-service" })
  steam64Id: string;

  @ApiProperty({ description: 'When they became friends' })
  since: Date;
}
