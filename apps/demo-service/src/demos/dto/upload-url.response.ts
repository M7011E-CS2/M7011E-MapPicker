import { ApiProperty } from '@nestjs/swagger';

/** 201 from POST /api/demos: where and until when the browser may upload the file. */
export class UploadUrlResponse {
  @ApiProperty({ format: 'uuid', example: '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a' })
  demoId: string;

  @ApiProperty({
    description:
      'Signed PUT link to object storage. Send the file as the body with the headers `If-None-Match: *` and the exact Content-Length; then call POST /api/demos/:id/complete.',
  })
  uploadUrl: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'The link stops working after this time' })
  expiresAt: Date;
}
