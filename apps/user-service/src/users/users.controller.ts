import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { type AuthUser, CurrentUser } from 'auth';
import { AVATAR_MAX_BYTES } from './avatar-image.js';
import { ProfileResponse } from './dto/profile.response.js';
import { Steam64IdResponse } from './dto/steam64-id.response.js';
import { UpdateConsentDto } from './dto/update-consent.dto.js';
import { UpdateDisplayNameDto } from './dto/update-display-name.dto.js';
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

  // Post endpoints

  /** Starts a new import of the caller's Leetify data. It runs in the background (leetify-service). */
  @Post('me/import')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Request an import of the caller's Leetify data" })
  @ApiNoContentResponse({ description: 'The import is requested' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet (call GET /users/me first)' })
  @ApiConflictResponse({ description: 'Consent not given, or no Steam64 ID linked' })
  @ApiTooManyRequestsResponse({ description: 'An import was requested less than a minute ago' })
  async requestMyImport(@CurrentUser() user: AuthUser): Promise<void> {
    if (!(await this.usersService.requestImport(user.userId))) {
      throw new NotFoundException('User not found');
    }
  }

  // Put endpoints

  /** Gives or withdraws consent. Withdrawing also deletes the Steam64 ID, picture and all stats. */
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

  /** Sets the name the caller's friends see. Returns the updated profile. */
  @Put('me/display-name')
  @ApiOperation({ summary: "Set the caller's display name" })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiBadRequestResponse({ description: 'displayName is missing or not a valid display name' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet (call GET /users/me first)' })
  @ApiConflictResponse({ description: 'Consent not given yet' })
  async updateMyDisplayName(
    @CurrentUser() user: AuthUser,
    @Body() body: UpdateDisplayNameDto,
  ): Promise<ProfileResponse> {
    const profile = await this.usersService.updateDisplayName(user.userId, body.displayName);
    if (!profile) {
      throw new NotFoundException('User not found');
    }
    return this.toProfileResponse(profile);
  }

  /**
   * Uploads a new profile picture (multipart/form-data, field "avatar"). The service
   * re-encodes it as a 512x512 WebP without metadata, stores it, deletes the old one and
   * returns the updated profile with a fresh temporary avatarUrl.
   *
   * Limits are checked in this order: size by multer while receiving (413, the file is never
   * fully buffered past the limit), then the real format from the bytes (415), then whether
   * it decodes (400).
   */
  @Put('me/avatar')
  @UseInterceptors(FileInterceptor('avatar', { limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } }))
  @ApiOperation({ summary: "Upload the caller's profile picture" })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { avatar: { type: 'string', format: 'binary', description: 'JPEG, PNG or WebP, max 5 MB' } },
      required: ['avatar'],
    },
  })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiBadRequestResponse({ description: 'No file in the "avatar" field, or the file is not a readable image' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet (call GET /users/me first)' })
  @ApiConflictResponse({ description: 'Consent not given yet' })
  @ApiPayloadTooLargeResponse({ description: 'The file is larger than 5 MB' })
  @ApiUnsupportedMediaTypeResponse({ description: 'The file is not a JPEG, PNG or WebP image' })
  async uploadMyAvatar(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<ProfileResponse> {
    if (!file) {
      throw new BadRequestException('Send the picture in a multipart field named "avatar"');
    }
    const profile = await this.usersService.setAvatar(user.userId, file.buffer);
    if (!profile) {
      throw new NotFoundException('User not found');
    }
    return this.toProfileResponse(profile);
  }

  /** Removes the caller's profile picture (and deletes the stored file). */
  @Delete('me/avatar')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove the caller's profile picture" })
  @ApiNoContentResponse({ description: 'The picture is removed (or there was none)' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiNotFoundResponse({ description: 'The caller has no user profile yet' })
  async removeMyAvatar(@CurrentUser() user: AuthUser): Promise<void> {
    if (!(await this.usersService.removeAvatar(user.userId))) {
      throw new NotFoundException('User not found');
    }
  }

  /**
   * Deletes the caller's MapPick data. Their login stays in Keycloak until they delete it there.
   * Note: the next GET /users/me with a valid token creates a new, empty profile.
   */
  @Delete('me')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete the caller's account data" })
  @ApiNoContentResponse({ description: 'The data is deleted (or there was none)' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid token' })
  @ApiServiceUnavailableResponse({ description: 'The profile picture could not be deleted; nothing was changed' })
  async deleteMyAccount(@CurrentUser() user: AuthUser): Promise<void> {
    await this.usersService.deleteAccount(user.userId);
  }

  //Helper methods

  /**
   * Maps a user row to the API response. Never return the entity itself: the stored
   * avatar key stays internal, the browser only gets a temporary signed link.
   */
  private async toProfileResponse(profile: User): Promise<ProfileResponse> {
    return {
      id: profile.id,
      avatarUrl: await this.usersService.getAvatarUrl(profile),
      steam64Id: profile.steam64Id,
      displayName: profile.displayName,
      consentGiven: profile.consentGiven,
      createdAt: profile.createdAt,
      onboardingStep: this.usersService.onboardingStep(profile),
    };
  }
}
