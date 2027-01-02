import { Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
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
import { RequestResultResponse } from '../friendships/dto/request-result.response.js';
import { SuggestionResponse } from './dto/suggestion.response.js';
import { SuggestionsService } from './suggestions.service.js';

/** People the caller often plays with. Who is calling always comes from the token. */
@ApiTags('suggestions')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
@ApiConflictResponse({ description: 'NOT_A_MEMBER' })
@Controller('suggestions')
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  @Get()
  @ApiOperation({ summary: 'Members the caller often plays with, most matches first. Empty when discoverable is off' })
  @ApiOkResponse({ type: [SuggestionResponse] })
  async list(@CurrentUser() user: AuthUser): Promise<SuggestionResponse[]> {
    return this.suggestions.list(user.userId);
  }

  @Post(':userId/request')
  @ApiOperation({ summary: 'Send a request to a suggested member' })
  @ApiCreatedResponse({ type: RequestResultResponse })
  @ApiBadRequestResponse({ description: 'userId is not a UUID' })
  @ApiNotFoundResponse({ description: "Not one of the caller's suggestions" })
  @ApiConflictResponse({
    description: 'NOT_A_MEMBER, ALREADY_FRIENDS, ALREADY_SENT or TOO_MANY_REQUESTS_SENT (`code` in the body)',
  })
  async sendRequest(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<RequestResultResponse> {
    return this.suggestions.sendRequest(user.userId, userId);
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Hide a suggestion for good' })
  @ApiNoContentResponse({ description: 'This person is not suggested again' })
  @ApiBadRequestResponse({ description: 'userId is not a UUID' })
  @ApiNotFoundResponse({ description: "Not one of the caller's suggestions" })
  async hide(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    await this.suggestions.hide(user.userId, userId);
  }
}
