import { Body, Controller, Get, NotFoundException, Patch, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { type AuthUser, CurrentUser } from 'auth';
import { MemberResponse } from './dto/member.response.js';
import { UpdateMemberDto } from './dto/update-member.dto.js';
import { formatFriendCode } from './friend-code.js';
import type { Member } from './member.entity.js';
import { MembersService } from './members.service.js';

function toResponse(member: Member): MemberResponse {
  return {
    displayName: member.displayName,
    friendCode: formatFriendCode(member.friendCode),
    discoverable: member.discoverable,
  };
}

/** The caller's own member data. Who is calling always comes from the token. */
@ApiTags('members')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
@Controller('me')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @ApiOperation({ summary: "The caller's name, friend code and setting" })
  @ApiOkResponse({ type: MemberResponse })
  @ApiNotFoundResponse({ description: 'Not a member (yet): no display name, or it has not arrived from user-service' })
  async getMe(@CurrentUser() user: AuthUser): Promise<MemberResponse> {
    const member = await this.members.find(user.userId);
    if (!member) throw new NotFoundException('Not a member yet');
    return toResponse(member);
  }

  @Patch()
  @ApiOperation({ summary: 'Turn being found by people you have played with on or off' })
  @ApiOkResponse({ type: MemberResponse })
  @ApiBadRequestResponse({ description: 'discoverable is missing or not a boolean' })
  @ApiConflictResponse({ description: 'NOT_A_MEMBER' })
  async updateMe(@CurrentUser() user: AuthUser, @Body() body: UpdateMemberDto): Promise<MemberResponse> {
    return toResponse(await this.members.setDiscoverable(user.userId, body.discoverable));
  }

  @Post('code')
  @ApiOperation({ summary: 'Get a new friend code. The old one stops working' })
  @ApiCreatedResponse({ type: MemberResponse })
  @ApiConflictResponse({ description: 'NOT_A_MEMBER' })
  async renewCode(@CurrentUser() user: AuthUser): Promise<MemberResponse> {
    return toResponse(await this.members.renewFriendCode(user.userId));
  }
}
