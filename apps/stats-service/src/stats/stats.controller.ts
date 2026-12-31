import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { DemoMatch } from './demo-match.entity.js';
import { DemoMatchResponse } from './dto/demo-match.response.js';
import { SnapshotResponse } from './dto/history.response.js';
import { MapStatsResponse } from './dto/map-stats.response.js';
import { MatchResponse } from './dto/match.response.js';
import { PlayerParamsDto } from './dto/player.params.js';
import { ProfileResponse, type SkillRatingsResponse } from './dto/profile.response.js';
import { DemosQueryDto, HistoryQueryDto, MatchesQueryDto } from './dto/stats.query.js';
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

/** Shown on every route: the steam64Id path parameter. */
const STEAM64_ID_PARAM = {
  name: 'steam64Id',
  example: '76561198034202275',
  description: "The player's Steam64 ID (7656119 followed by 10 digits)",
};

/**
 * Stats for one player, identified by Steam64 ID in the URL. Routes live at /players because
 * the ingress strips the `/api/stats` prefix: public `GET /api/stats/players/:id/maps` arrives
 * here as `GET /players/:id/maps`.
 *
 * Why the Steam64 ID comes from the URL and not from the token:
 * - user-service owns the link Keycloak user ↔ Steam64 ID. stats-service never knows which
 *   user is asking; it only answers questions about a player. The frontend gets the caller's
 *   Steam64 ID from user-service (`GET /api/users/me`) and calls these routes with it.
 * - Any logged-in user may read any player's stats, on purpose: Leetify data is effectively
 *   public, and the squad feature needs teammates' stats.
 *
 * The global JwtAuthGuard (packages/auth) still protects every route, but only to
 * authenticate the caller (401 without a valid token); nothing is read from the token here.
 * The ValidationPipe checks the Steam64 ID format (400) before anything reaches the database.
 */
@ApiTags('stats')
@ApiBearerAuth()
@ApiParam(STEAM64_ID_PARAM)
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired Keycloak token' })
@ApiBadRequestResponse({ description: 'steam64Id is not a Steam64 ID, or a query parameter is invalid' })
@Controller('players')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get(':steam64Id')
  @ApiOperation({ summary: "The player's latest imported Leetify profile" })
  @ApiOkResponse({ type: ProfileResponse })
  @ApiNotFoundResponse({ description: 'Nothing imported for this player (unknown Steam64 ID)' })
  async getProfile(@Param() { steam64Id }: PlayerParamsDto): Promise<ProfileResponse> {
    const found = await this.stats.findProfile(steam64Id);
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

  @Get(':steam64Id/history')
  @ApiOperation({
    summary: "The player's ranks and ratings over time, oldest first (one entry per import)",
    description: 'An unknown player gets an empty array, not 404.',
  })
  @ApiOkResponse({ type: [SnapshotResponse] })
  async getHistory(@Param() { steam64Id }: PlayerParamsDto, @Query() query: HistoryQueryDto): Promise<SnapshotResponse[]> {
    const snapshots = await this.stats.history(steam64Id, { from: query.from, to: query.to });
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

  @Get(':steam64Id/maps')
  @ApiOperation({
    summary: "The player's per-map totals, most played first",
    description: 'An unknown player gets an empty array, not 404.',
  })
  @ApiOkResponse({ type: [MapStatsResponse] })
  async getMaps(@Param() { steam64Id }: PlayerParamsDto): Promise<MapStatsResponse[]> {
    return this.stats.mapStats(steam64Id);
  }

  @Get(':steam64Id/matches')
  @ApiOperation({
    summary: "The player's imported matches, newest first, with Leetify's per-match values",
    description: 'An unknown player gets an empty array, not 404.',
  })
  @ApiOkResponse({ type: [MatchResponse] })
  async getMatches(@Param() { steam64Id }: PlayerParamsDto, @Query() query: MatchesQueryDto): Promise<MatchResponse[]> {
    const matches = await this.stats.listMatches(steam64Id, {
      map: query.map,
      limit: query.limit ?? 50,
      offset: query.offset ?? 0,
    });
    return matches.map((m) => this.toMatchResponse(m));
  }

  @Get(':steam64Id/demos')
  @ApiOperation({
    summary: "The player's matches from uploaded demos, newest first (computed by MapPick, not Leetify data)",
    description: 'Not included in the per-map totals. An unknown player gets an empty array, not 404.',
  })
  @ApiOkResponse({ type: [DemoMatchResponse] })
  async getDemos(@Param() { steam64Id }: PlayerParamsDto, @Query() query: DemosQueryDto): Promise<DemoMatchResponse[]> {
    const matches = await this.stats.listDemoMatches(steam64Id, query.limit ?? 20);
    return matches.map((m) => this.toDemoMatchResponse(m));
  }

  /** Drops steam64_id (already in the URL) and the internal match_key and created_at. */
  private toDemoMatchResponse({ steam64Id, matchKey, createdAt, ...response }: DemoMatch): DemoMatchResponse {
    void [steam64Id, matchKey, createdAt];
    return response;
  }

  /** Drops steam64_id: it is already in the URL. */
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
