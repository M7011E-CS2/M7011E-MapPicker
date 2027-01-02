import { ApiProperty } from '@nestjs/swagger';

/** A request someone sent to the caller. Shows who it is, so the caller can decide. */
export class ReceivedRequestResponse {
  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ example: 'Sana' })
  displayName: string;

  @ApiProperty({ example: '76561198000000000' })
  steam64Id: string;

  @ApiProperty({ type: Number, nullable: true, example: 11, description: 'null = unknown, not zero' })
  matchesTogether: number | null;

  @ApiProperty()
  createdAt: Date;
}

/** A request the caller sent. No Steam64 ID: the other person has not agreed to show it. */
export class SentRequestResponse {
  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ example: 'Viktor' })
  displayName: string;

  @ApiProperty()
  createdAt: Date;
}

/** Unanswered requests, newest first. */
export class RequestsResponse {
  @ApiProperty({ type: [ReceivedRequestResponse] })
  received: ReceivedRequestResponse[];

  @ApiProperty({ type: [SentRequestResponse] })
  sent: SentRequestResponse[];
}
