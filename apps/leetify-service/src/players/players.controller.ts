import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ServiceUnavailableException,
} from '@nestjs/common';
import { LeetifyNotFoundError, LeetifyUnavailableError } from '../leetify/leetify.errors.js';
import { toPlayerRanks } from '../leetify/leetify.mapper.js';
import { LeetifyService } from '../leetify/leetify.service.js';
import type { PlayerProfileResponse } from './dto/player-profile.response.js';
import { Steam64IdParamDto } from './dto/steam64-id-param.dto.js';

/**
 * TODO(demo): REDO THIS FLOW. This synchronous read endpoint exists only for the demo
 * (frontend input box → instant result). It bypasses user-service and the event flow.
 * The real flow is:
 *   frontend → user-service (POST /users/me/import, saves steam64Id)
 *     → import.requested → leetify-service (ImportRequestedListener)
 *     → profile.imported → stored by user-service/stats-service → frontend reads it from there.
 * When that is in place, delete this controller (and its route in the Vite proxy / ingress).
 *
 * TODO: protect with the shared Keycloak JWT guard once packages/auth exists.
 * Routes live at /players because the ingress / Vite proxy strips the `/api/leetify` prefix.
 */
@Controller('players')
export class PlayersController {
  constructor(private readonly leetify: LeetifyService) {}

  /**
   * 200 profile · 400 invalid Steam64 ID (ValidationPipe) · 404 not on Leetify ·
   * 503 Leetify unavailable after retries.
   */
  @Get(':steam64Id/profile')
  async getProfile(@Param() params: Steam64IdParamDto): Promise<PlayerProfileResponse> {
    try {
      const profile = await this.leetify.getProfile(params.steam64Id); // Redis cache first
      return {
        name: profile.name,
        winrate: profile.winrate,
        totalMatches: profile.total_matches,
        ranks: toPlayerRanks(profile.ranks),
      };
    } catch (error) {
      // Translate our internal Leetify errors into HTTP status codes.
      if (error instanceof LeetifyNotFoundError) {
        throw new NotFoundException('No Leetify profile found for this Steam64 ID');
      }
      if (error instanceof LeetifyUnavailableError) {
        throw new ServiceUnavailableException('Leetify is unavailable, try again later');
      }
      throw error; // anything else → 500
    }
  }
}
