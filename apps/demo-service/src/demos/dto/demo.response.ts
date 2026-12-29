import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { DemoFailReason, DemoStatus } from 'contracts';

const STATUSES: DemoStatus[] = ['PENDING', 'QUEUED', 'PROCESSING', 'PARSED', 'FAILED'];
const FAIL_REASONS: DemoFailReason[] = ['INVALID_FILE', 'INCOMPLETE', 'PLAYER_NOT_IN_DEMO', 'PARSER_ERROR'];

/**
 * One demo upload, as the owner sees it. GET /api/demos returns a list of these without
 * queuePosition / estimatedSecondsLeft; GET /api/demos/:id adds them while the demo waits or runs.
 */
export class DemoResponse {
  @ApiProperty({ format: 'uuid', example: '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a' })
  id: string;

  @ApiProperty({ enum: STATUSES, example: 'QUEUED' })
  status: DemoStatus;

  @ApiProperty({ enum: FAIL_REASONS, nullable: true, example: null, description: 'Set only when status is FAILED' })
  failReason: DemoFailReason | null;

  @ApiProperty({ example: 157_286_400 })
  sizeBytes: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When the match was played, if known' })
  playedAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When the upload was accepted' })
  queuedAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When parsing started' })
  parseStartedAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When it reached PARSED or FAILED' })
  finishedAt: Date | null;

  @ApiPropertyOptional({ example: 2, description: 'Only on GET /api/demos/:id while QUEUED/PROCESSING: demos ahead of this one' })
  queuePosition?: number;

  @ApiPropertyOptional({ example: 45, description: 'Only on GET /api/demos/:id while QUEUED/PROCESSING: rough seconds until done' })
  estimatedSecondsLeft?: number;
}
