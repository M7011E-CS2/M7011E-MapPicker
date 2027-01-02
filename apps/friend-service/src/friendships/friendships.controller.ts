import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { type AuthUser, CurrentUser } from 'auth';
import { FriendResponse } from './dto/friend.response.js';
import { RequestResultResponse } from './dto/request-result.response.js';
import { RequestsResponse } from './dto/requests.response.js';
import { SendRequestDto } from './dto/send-request.dto.js';
import { FriendshipsService } from './friendships.service.js';

/**
 * The caller's friends and friend requests. Who is calling always comes from the token; the
 * `userId` in a path is the other person.
 * No path prefix: the ingress strips /api/friends, so /api/friends/requests arrives as /requests.
 */
@ApiTags('friends')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
@ApiConflictResponse({ description: 'NOT_A_MEMBER' })
@Controller()
export class FriendshipsController {
  constructor(private readonly friendships: FriendshipsService) {}

  @Get()
  @ApiOperation({ summary: "The caller's friends, by display name" })
  @ApiOkResponse({ type: [FriendResponse] })
  async listFriends(@CurrentUser() user: AuthUser): Promise<FriendResponse[]> {
    return this.friendships.listFriends(user.userId);
  }

  @Get('requests')
  @ApiOperation({ summary: 'Unanswered requests the caller got and sent, newest first' })
  @ApiOkResponse({ type: RequestsResponse })
  async listRequests(@CurrentUser() user: AuthUser): Promise<RequestsResponse> {
    return this.friendships.listRequests(user.userId);
  }

  @Post('requests')
  @ApiOperation({ summary: 'Send a request with a friend code' })
  @ApiCreatedResponse({ type: RequestResultResponse })
  @ApiBadRequestResponse({ description: 'friendCode is missing or not a friend code' })
  @ApiNotFoundResponse({ description: 'No member has this code' })
  @ApiConflictResponse({
    description: 'NOT_A_MEMBER, OWN_CODE, ALREADY_FRIENDS, ALREADY_SENT or TOO_MANY_REQUESTS_SENT (`code` in the body)',
  })
  async sendRequest(@CurrentUser() user: AuthUser, @Body() body: SendRequestDto): Promise<RequestResultResponse> {
    return this.friendships.sendRequestByCode(user.userId, body.friendCode);
  }

  @Post('requests/:userId/accept')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Accept a request from this user' })
  @ApiNoContentResponse({ description: 'They are now friends' })
  @ApiBadRequestResponse({ description: 'userId is not a UUID' })
  @ApiNotFoundResponse({ description: 'No request from this user' })
  async acceptRequest(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    await this.friendships.acceptRequest(user.userId, userId);
  }

  @Delete('requests/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Decline a request from this user, or take back one sent to them' })
  @ApiNoContentResponse({ description: 'The request is gone' })
  @ApiBadRequestResponse({ description: 'userId is not a UUID' })
  @ApiNotFoundResponse({ description: 'No pending request between the two' })
  async deleteRequest(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    await this.friendships.deleteRequest(user.userId, userId);
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a friend' })
  @ApiNoContentResponse({ description: 'They are no longer friends' })
  @ApiBadRequestResponse({ description: 'userId is not a UUID' })
  @ApiNotFoundResponse({ description: 'They are not friends' })
  async removeFriend(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    await this.friendships.removeFriend(user.userId, userId);
  }
}
