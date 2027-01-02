import { ApiProperty } from '@nestjs/swagger';

/** Someone the caller often plays with. No Steam64 ID: only friends and receivers of a request see it. */
export class SuggestionResponse {
  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ example: 'Tove' })
  displayName: string;

  @ApiProperty({ example: 14, description: 'Recent matches together, counted by Leetify' })
  matches: number;
}
