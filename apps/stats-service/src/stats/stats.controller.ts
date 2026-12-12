import { Controller, Get, NotFoundException, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { type AuthUser, CurrentUser } from 'auth';
import { SnapshotResponse } from './dto/history.response.js';
import { MapStatsResponse } from './dto/map-stats.response.js';
import { MatchResponse } from './dto/match.response.js';
import { ProfileResponse, type SkillRatingsResponse } from './dto/profile.response.js';
import { HistoryQueryDto, MatchesQueryDto } from './dto/stats.query.js';
import type { PlayerMatch } from './player-match.entity.js';
import type { PlayerProfile } from './player-profile.entity.js';
import type { ProfileSnapshot } from './profile-snapshot.entity.js';
import { StatsService } from './stats.service.js';

/** The rating columns are the same on player_profiles and profile_snapshots. */
function toSkillRatings(row: PlayerProfile | ProfileSnapshot): SkillRatingsResponse {
  return {
    aim: row.ratingAim,
    positioning: row.ratingPositioning,
    utility: row.ratingUtility,
    clutch: row.ratingClutch,
    opening: row.ratingOpening,
    ctLeetify: row.ratingCtLeetify,
    tLeetify: row.ratingTLeetify,
  };
}

/**
 * The caller's Steam64 ID, from the verified token's `steam64_id` claim.
 * No claim = the user has not linked a Steam ID yet: 404 (nothing to show), not 500.
 */
function linkedSteam64Id(user: AuthUser): string {
  if (!user.steam64Id) throw new NotFoundException('No Steam ID linked');
  return user.steam64Id;
}

/**
 * The caller's own stats. Routes live at /me because the ingress strips the `/api/stats`
 * prefix: public `GET /api/stats/me/maps` arrives here as `GET /me/maps`.
 *
 * Protected by the global JwtAuthGuard (packages/auth). The player is always the Steam64 ID
 * in the verified token (`steam64_id` claim, set by user-service), never from the URL, so
 * nobody can read another player's stats.
 */
@ApiTags('stats')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired Keycloak token' })
@ApiNotFoundResponse({ description: 'No Steam ID linked to the account (token has no steam64_id claim)' })
@Controller('me')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get()
  @ApiOperation({ summary: "The caller's latest imported Leetify profile" })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiNotFoundResponse({ description: 'No Steam ID linked, or nothing imported for this player yet' })
  async getProfile(@CurrentUser() user: AuthUser): Promise<ProfileResponse> {
    const found = await this.stats.findProfile(linkedSteam64Id(user));
    if (!found) throw new NotFoundException('No stats imported yet');
    const { profile, competitiveRanks } = found;
    return {
      winrate: profile.winrate,
      totalMatches: profile.totalMatches,
      ranks: {
        premier: profile.rankPremier,
        faceit: profile.rankFaceit,
        faceitElo: profile.rankFaceitElo,
        leetify: profile.rankLeetify,
        wingman: profile.rankWingman,
        renown: profile.rankRenown,
        competitive: competitiveRanks.map((r) => ({ mapName: r.mapName, rank: r.rank })),
      },
      skillRatings: toSkillRatings(profile),
      updatedAt: profile.updatedAt,
    };
  }

  @Get('history')
  @ApiOperation({ summary: "The caller's ranks and ratings over time, oldest first (one entry per import)" })
  @ApiOkResponse({ type: [SnapshotResponse] })
  @ApiBadRequestResponse({ description: 'from/to is not a valid date' })
  async getHistory(@CurrentUser() user: AuthUser, @Query() query: HistoryQueryDto): Promise<SnapshotResponse[]> {
    const snapshots = await this.stats.history(linkedSteam64Id(user), { from: query.from, to: query.to });
    return snapshots.map((s) => ({
      takenAt: s.takenAt,
      winrate: s.winrate,
      totalMatches: s.totalMatches,
      ranks: {
        premier: s.rankPremier,
        faceit: s.rankFaceit,
        faceitElo: s.rankFaceitElo,
        leetify: s.rankLeetify,
        wingman: s.rankWingman,
        renown: s.rankRenown,
      },
      skillRatings: toSkillRatings(s),
    }));
  }

  @Get('maps')
  @ApiOperation({ summary: "The caller's per-map totals, most played first (empty if nothing imported)" })
  @ApiOkResponse({ type: [MapStatsResponse] })
  async getMaps(@CurrentUser() user: AuthUser): Promise<MapStatsResponse[]> {
    return this.stats.mapStats(linkedSteam64Id(user));
  }

  @Get('matches')
  @ApiOperation({ summary: "The caller's imported matches, newest first, with Leetify's per-match values" })
  @ApiOkResponse({ type: [MatchResponse] })
  @ApiBadRequestResponse({ description: 'Invalid map or limit' })
  async getMatches(@CurrentUser() user: AuthUser, @Query() query: MatchesQueryDto): Promise<MatchResponse[]> {
    const matches = await this.stats.listMatches(linkedSteam64Id(user), { map: query.map, limit: query.limit ?? 50 });
    return matches.map((m) => this.toMatchResponse(m));
  }

  /** Drops steam64_id: the caller already knows it's theirs. */
  private toMatchResponse(m: PlayerMatch): MatchResponse {
    return {
      matchId: m.matchId,
      finishedAt: m.finishedAt,
      mapName: m.mapName,
      dataSource: m.dataSource,
      outcome: m.outcome,
      roundsWon: m.roundsWon,
      roundsLost: m.roundsLost,
      kills: m.kills,
      deaths: m.deaths,
      leetifyRating: m.leetifyRating,
      ctLeetifyRating: m.ctLeetifyRating,
      tLeetifyRating: m.tLeetifyRating,
      assists: m.assists,
      headshotKills: m.headshotKills,
      totalDamage: m.totalDamage,
      damagePerRound: m.damagePerRound,
      roundsSurvived: m.roundsSurvived,
      mvps: m.mvps,
      multi3k: m.multi3k,
      multi4k: m.multi4k,
      multi5k: m.multi5k,
    };
  }
}
