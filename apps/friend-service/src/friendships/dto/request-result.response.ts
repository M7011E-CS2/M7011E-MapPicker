import { ApiProperty } from '@nestjs/swagger';
import type { FriendshipStatus } from '../friendship.entity.js';

/** What happened when the caller sent a request. No Steam64 ID: see SentRequestResponse. */
export class RequestResultResponse {
  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ example: 'Ida' })
  displayName: string;

  @ApiProperty({
    enum: ['PENDING', 'ACCEPTED'],
    description: 'ACCEPTED = the other person had already sent the caller a request, so they are friends at once',
  })
  status: FriendshipStatus;
}
