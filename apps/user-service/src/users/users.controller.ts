import { Body, Controller, Get, NotFoundException, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { type AuthUser, CurrentUser } from 'auth';
import { ProfileResponse } from './dto/profile.response.js';
import { Steam64IdResponse } from './dto/steam64-id.response.js';
import { UpdateConsentDto } from './dto/update-consent.dto.js';
import { UpdateSteam64IdDto } from './dto/update-steam64-id.dto.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

/**
 * Profile, Steam64 ID, consent and account deletion for the logged-in user.
 *
 * No path prefix: the ingress (and the Vite dev proxy) route /api/users/* to this service
 * and strip that prefix, so the browser's /api/users/me arrives here as /me.
 */
@ApiTags('users')
@ApiBearerAuth()
@Controller()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}
  //Get endpoints 


  /**
   * The caller's profile. On the first call after sign-up there is no row yet, so one is
   * created (no consent, no Steam64 ID). `onboardingStep` tells the frontend what the user
   * must do next; it shows the onboarding page until the step is 'done'.
   */
  @Get('me')
  @ApiOperation({ summary: "Get the caller's profile, creating it on first visit" })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  async getMyProfile(@CurrentUser() user: AuthUser): Promise<ProfileResponse> {
    const profile = await this.usersService.findOrCreate(user.userId);
    return this.toProfileResponse(profile);
  }

  //Create endpoints for images

  @Get('me/steam64-id')
  @ApiOperation({ summary: "Get the caller's Steam64 ID" })
  @ApiOkResponse({ type: Steam64IdResponse })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet' })
  async getMySteam64Id(@CurrentUser() user: AuthUser): Promise<Steam64IdResponse> {
    const profile = await this.usersService.findById(user.userId);
    if (!profile) {
      throw new NotFoundException('User not found');
    }
    return { steam64Id: profile.steam64Id };
  }

  @Get('me/consent')
  @ApiOperation({ summary: "Get the caller's consent status" })
  @ApiOkResponse({ description: 'The caller has given consent' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet' })
  async getMyConsent(@CurrentUser() user: AuthUser): Promise<{ consentGiven: boolean }> {
    const profile = await this.usersService.findById(user.userId);
    if (!profile) {
      throw new NotFoundException('User not found');
    }
    return { consentGiven: profile.consentGiven };
  }

  @Get('me/creationDate')
  @ApiOperation({ summary: "Get the caller's account creation date" })
  @ApiOkResponse({ description: 'The caller has a user profile' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet' })
  async getMyCreationDate(@CurrentUser() user: AuthUser): Promise<{ creationDate: Date }> {
    const profile = await this.usersService.findById(user.userId);
    if (!profile) {
      throw new NotFoundException('User not found');
    }
    return { creationDate: profile.createdAt };
  }

  // Put endpoints
  @Put('me/consent')
  @ApiOperation({ summary: "Update the caller's consent status" })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiBadRequestResponse({ description: 'consentGiven is missing or not a boolean' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet (call GET /users/me first)' })
  async updateMyConsent(@CurrentUser() user: AuthUser, @Body() body: UpdateConsentDto): Promise<ProfileResponse> {
    const profile = await this.usersService.updateConsent(user.userId, body.consentGiven);
    if (!profile) {
      throw new NotFoundException('User not found');
    }
    return this.toProfileResponse(profile);
  }


  /** Links a Steam64 ID to the caller. Returns the updated profile with the next step. */
  @Put('me/steam64-id')
  @ApiOperation({ summary: "Set the caller's Steam64 ID" })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiBadRequestResponse({ description: 'steam64Id is missing or not a valid Steam64 ID' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet (call GET /users/me first)' })
  @ApiConflictResponse({ description: 'Consent not given yet, or the ID is linked to another account' })
  async updateMySteam64Id(@CurrentUser() user: AuthUser, @Body() body: UpdateSteam64IdDto): Promise<ProfileResponse> {
    const profile = await this.usersService.updateSteam64Id(user.userId, body.steam64Id);
    if (!profile) {
      throw new NotFoundException('User not found');
    }
    return this.toProfileResponse(profile);
  }

  //Helper methods

  /** Maps a user row to the API response. Never return the entity itself. */
  private toProfileResponse(profile: User): ProfileResponse {
    return {
      id: profile.id,
      avatarUrl: profile.avatarKey, // TODO: presigned URL from StorageService, not the raw key
      steam64Id: profile.steam64Id,
      consentGiven: profile.consentGiven,
      createdAt: profile.createdAt,
      onboardingStep: this.usersService.onboardingStep(profile),
    };
  }
}
