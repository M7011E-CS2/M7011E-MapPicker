import { ApiProperty } from '@nestjs/swagger';

/** The caller's own member data. */
export class MemberResponse {
  @ApiProperty({ example: 'Rasmus', description: 'What other members see. Changed in user-service' })
  displayName: string;

  @ApiProperty({ example: '7K4Q-92XD', description: 'Others can send the caller a request with this code' })
  friendCode: string;

  @ApiProperty({ example: false, description: 'Whether people the caller has played with can get them as a suggestion' })
  discoverable: boolean;
}
