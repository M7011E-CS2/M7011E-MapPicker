import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { type AuthUser, CurrentUser } from 'auth';
import { DemosService } from './demos.service.js';
import { CreateDemoDto } from './dto/create-demo.dto.js';
import { DemoIdParams } from './dto/demo-id.params.js';
import { DemoResponse } from './dto/demo.response.js';
import { ListDemosQueryDto } from './dto/list-demos.query.js';
import { UploadUrlResponse } from './dto/upload-url.response.js';

/**
 * The caller's demo uploads. Routes only: every decision is in DemosService.
 *
 * No path prefix: the ingress strips `/api/demos`, so public `POST /api/demos/:id/complete`
 * arrives here as `POST /:id/complete`.
 *
 * The owner is ALWAYS @CurrentUser's steam64Id, never a value from the URL or body. It is not in
 * the token: the gateway looks it up in user-service and sets the X-Steam64-Id header, which the
 * guard reads because this service uses AuthModule.forRoot({ gatewayIdentity: true }).
 * No linked Steam account → 409. Another user's demo answers 404, like a missing one.
 * The global JwtAuthGuard gives 401 without a valid token; the ValidationPipe gives 400.
 */
@ApiTags('demos')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired Keycloak token' })
@ApiConflictResponse({ description: 'No Steam account linked to this user (or consent withdrawn)' })
@Controller()
export class DemosController {
  constructor(private readonly demos: DemosService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Start an upload: returns a signed PUT link for exactly `size` bytes',
    description: 'Upload the file with the link, then call POST /api/demos/:id/complete.',
  })
  @ApiCreatedResponse({ type: UploadUrlResponse })
  @ApiBadRequestResponse({ description: 'size missing, not a whole number, below 1 KiB or above 500 MiB; or playedAt not an ISO 8601 date' })
  @ApiTooManyRequestsResponse({ description: 'Too many active demos for this user, or the queue is full' })
  create(@CurrentUser() user: AuthUser, @Body() body: CreateDemoDto): Promise<UploadUrlResponse> {
    return this.demos.create(user, body.size, body.playedAt);
  }

  @Get()
  @ApiOperation({ summary: "The caller's demos, newest first (no estimate; use GET /api/demos/:id for that)" })
  @ApiOkResponse({ type: [DemoResponse] })
  @ApiBadRequestResponse({ description: 'limit is not a whole number from 1 to 100' })
  list(@CurrentUser() user: AuthUser, @Query() query: ListDemosQueryDto): Promise<DemoResponse[]> {
    return this.demos.list(user, query.limit);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'The upload is done: check the file and queue it for parsing',
    description:
      'An invalid file ends as FAILED/INVALID_FILE (still 200). Calling it again, or twice at once, is safe: it returns the current state.',
  })
  @ApiOkResponse({ type: DemoResponse })
  @ApiBadRequestResponse({ description: 'id is not a UUID' })
  @ApiNotFoundResponse({ description: 'No such demo for this user' })
  @ApiConflictResponse({ description: 'The file has not been uploaded yet, or no Steam account is linked' })
  complete(@CurrentUser() user: AuthUser, @Param() { id }: DemoIdParams): Promise<DemoResponse> {
    return this.demos.complete(user, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Status of one demo, with queue position and estimate while it waits or runs' })
  @ApiOkResponse({ type: DemoResponse })
  @ApiBadRequestResponse({ description: 'id is not a UUID' })
  @ApiNotFoundResponse({ description: 'No such demo for this user' })
  get(@CurrentUser() user: AuthUser, @Param() { id }: DemoIdParams): Promise<DemoResponse> {
    return this.demos.get(user, id);
  }
}
