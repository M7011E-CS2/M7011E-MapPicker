import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import { ApiError, apiFetch } from './client'

// The player's imported Leetify data, from stats-service (/api/stats).

/** The player's totals on one map (mirrors stats-service's MapStatsResponse). */
export interface MapStats {
  mapName: string
  matches: number
  wins: number
  losses: number
  ties: number
  /** wins / matches (0–1), computed by MapPick from the match outcomes. */
  winrate: number
  kills: number
  deaths: number
  /** Headshot kills / kills (0–1). null if no match has headshot data. */
  headshotPercentage: number | null
  /** Total damage / rounds played. null if no match has damage data. */
  averageDamagePerRound: number | null
  /**
   * Rounds played on the map. Missing (undefined) at runtime until the stats-service version
   * that sends it is deployed: code that uses it must handle that.
   */
  rounds: number
  /**
   * The player's own average Leetify Rating on the map, calculated by MapPick from the match
   * ratings, weighted by rounds. Leetify's raw scale (e.g. 0.0342). null if there are no rounds;
   * undefined at runtime on an older stats-service, like `rounds`.
   */
  averageLeetifyRating: number | null
  multi3k: number
  multi4k: number
  multi5k: number
  lastPlayedAt: string
}

/**
 * One imported match (mirrors stats-service's MatchResponse). Every value is Leetify's own.
 * The detail fields are null for matches imported before they were stored.
 */
export interface Match {
  matchId: string
  finishedAt: string
  mapName: string
  dataSource: string
  outcome: 'win' | 'loss' | 'tie'
  roundsWon: number
  roundsLost: number
  kills: number
  deaths: number
  leetifyRating: number
  ctLeetifyRating: number | null
  tLeetifyRating: number | null
  assists: number | null
  headshotKills: number | null
  totalDamage: number | null
  damagePerRound: number | null
  roundsSurvived: number | null
  mvps: number | null
  multi3k: number | null
  multi4k: number | null
  multi5k: number | null
}

/** The player's CS2 Competitive skill group on one map (stats-service's CompetitiveRankResponse). */
export interface CompetitiveRank {
  mapName: string
  /** Skill group as Leetify reports it: 1 = Silver I … 18 = The Global Elite. */
  rank: number
}

/**
 * Leetify's skill ratings (stats-service's SkillRatingsResponse). null = Leetify sent none.
 * Two different scales, see formatSkillScore and formatRating in maps.ts.
 */
export interface SkillRatings {
  /** 0–100. */
  aim: number | null
  /** 0–100. */
  positioning: number | null
  /** 0–100. */
  utility: number | null
  /** Raw, e.g. 0.14 (shown as +14.00). */
  clutch: number | null
  /** Raw, e.g. 0.03 (shown as +3.00). */
  opening: number | null
  /** Leetify Rating on the CT side, raw. */
  ctLeetify: number | null
  /** Leetify Rating on the T side, raw. */
  tLeetify: number | null
}

/**
 * The player's latest Leetify profile (stats-service's ProfileResponse). Every value is
 * Leetify's own. It has a few more fields (wingman, renown); only these are used.
 */
export interface StatsProfile {
  /** Overall win rate 0–1, from Leetify. */
  winrate: number
  totalMatches: number
  /** Ranks as Leetify reports them. null = Leetify sent none. */
  ranks: {
    /** CS2 Premier rating, e.g. 17240. */
    premier: number | null
    /** FACEIT level 1–10. */
    faceit: number | null
    /** FACEIT Elo, e.g. 1680. */
    faceitElo: number | null
    /** Leetify's overall rating, already on the display scale, e.g. 2.68 (see formatLeetifyRank). */
    leetify: number | null
    /** Skill group per map ([] = none). */
    competitive: CompetitiveRank[]
  }
  skillRatings: SkillRatings
  /** When this data was imported. */
  updatedAt: string
}

/**
 * The profile at one import (stats-service's SnapshotResponse), for the progress chart.
 * No per-map ranks: stats-service keeps those only for the latest profile.
 */
export interface ProfileSnapshot {
  /** When this import was stored. */
  takenAt: string
  winrate: number
  totalMatches: number
  ranks: {
    premier: number | null
    faceit: number | null
    faceitElo: number | null
    leetify: number | null
  }
  skillRatings: SkillRatings
}

/** How many recent matches the Maps page shows for one map. */
const RECENT_MATCHES_LIMIT = 8
/** How many matches the map details page loads: the most stats-service returns at once. */
export const MAP_MATCHES_LIMIT = 200
/** Matches per page in the list of all matches ("Show more matches" loads the next page). */
const MATCHES_PAGE_SIZE = 50

export const statsKeys = {
  all: ['stats'] as const,
  maps: (steam64Id: string) => [...statsKeys.all, 'maps', steam64Id] as const,
  recentMatches: (steam64Id: string, mapName: string) =>
    [...statsKeys.all, 'matches', steam64Id, mapName] as const,
  // Its own key (not 'matches'), so the 8-match and 200-match lists never share a cache entry.
  // Under statsKeys.all, so the import refetch updates it too.
  mapMatches: (steam64Id: string, mapName: string) =>
    [...statsKeys.all, 'map-matches', steam64Id, mapName] as const,
  // The paged list of all matches. Includes the chosen map (null = all maps), so each filter has
  // its own cache entry. Under statsKeys.all, so the import refetch updates it too.
  allMatches: (steam64Id: string, mapName: string | null) =>
    [...statsKeys.all, 'all-matches', steam64Id, mapName] as const,
  profile: (steam64Id: string) => [...statsKeys.all, 'profile', steam64Id] as const,
  // Under statsKeys.all, so the import refetch updates it too.
  history: (steam64Id: string) => [...statsKeys.all, 'history', steam64Id] as const,
}

function playerPath(steam64Id: string): string {
  return `/stats/players/${encodeURIComponent(steam64Id)}`
}

/** Totals per map. An empty list means nothing has been imported yet. */
export function getMapStats(steam64Id: string, signal?: AbortSignal): Promise<MapStats[]> {
  return apiFetch<MapStats[]>(`${playerPath(steam64Id)}/maps`, { signal })
}

/** The latest `limit` matches on one map, newest first. */
function getMatchesOnMap(steam64Id: string, mapName: string, limit: number, signal?: AbortSignal): Promise<Match[]> {
  const query = new URLSearchParams({ map: mapName, limit: String(limit) })
  return apiFetch<Match[]>(`${playerPath(steam64Id)}/matches?${query}`, { signal })
}

/** The latest 8 matches on one map, for the Maps page banner. */
export function getRecentMatches(steam64Id: string, mapName: string, signal?: AbortSignal): Promise<Match[]> {
  return getMatchesOnMap(steam64Id, mapName, RECENT_MATCHES_LIMIT, signal)
}

/** Up to 200 matches on one map, for the map details page (chart and table). */
export function getMapMatches(steam64Id: string, mapName: string, signal?: AbortSignal): Promise<Match[]> {
  return getMatchesOnMap(steam64Id, mapName, MAP_MATCHES_LIMIT, signal)
}

/** One page of the player's matches, newest first, optionally on one map. Needs `offset` on stats-service. */
export function getMatchesPage(
  steam64Id: string,
  mapName: string | null,
  offset: number,
  signal?: AbortSignal,
): Promise<Match[]> {
  const query = new URLSearchParams({ limit: String(MATCHES_PAGE_SIZE), offset: String(offset) })
  if (mapName !== null) {
    query.set('map', mapName)
  }
  return apiFetch<Match[]>(`${playerPath(steam64Id)}/matches?${query}`, { signal })
}

/**
 * The profile, or null when nothing has been imported yet. stats-service answers 404 in that
 * case, which is a normal state, not an error to show.
 */
export async function getStatsProfile(steam64Id: string, signal?: AbortSignal): Promise<StatsProfile | null> {
  try {
    return await apiFetch<StatsProfile>(playerPath(steam64Id), { signal })
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null
    }
    throw error
  }
}

/** The profile at every import, oldest first. An empty list means nothing has been imported yet. */
function getStatsHistory(steam64Id: string, signal?: AbortSignal): Promise<ProfileSnapshot[]> {
  return apiFetch<ProfileSnapshot[]>(`${playerPath(steam64Id)}/history`, { signal })
}

export const mapStatsQuery = (steam64Id: string) =>
  queryOptions({
    queryKey: statsKeys.maps(steam64Id),
    queryFn: ({ signal }) => getMapStats(steam64Id, signal),
  })

export const recentMatchesQuery = (steam64Id: string, mapName: string) =>
  queryOptions({
    queryKey: statsKeys.recentMatches(steam64Id, mapName),
    queryFn: ({ signal }) => getRecentMatches(steam64Id, mapName, signal),
  })

export const mapMatchesQuery = (steam64Id: string, mapName: string) =>
  queryOptions({
    queryKey: statsKeys.mapMatches(steam64Id, mapName),
    queryFn: ({ signal }) => getMapMatches(steam64Id, mapName, signal),
  })

/**
 * Every match, 50 at a time. pageParam is the offset: 0 for the first page, then the number of
 * matches loaded so far. A page with fewer than 50 matches is the last one.
 */
export const allMatchesQuery = (steam64Id: string, mapName: string | null) =>
  infiniteQueryOptions({
    queryKey: statsKeys.allMatches(steam64Id, mapName),
    queryFn: ({ pageParam, signal }) => getMatchesPage(steam64Id, mapName, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === MATCHES_PAGE_SIZE ? allPages.reduce((sum, page) => sum + page.length, 0) : undefined,
  })

export const statsProfileQuery = (steam64Id: string) =>
  queryOptions({
    queryKey: statsKeys.profile(steam64Id),
    queryFn: ({ signal }) => getStatsProfile(steam64Id, signal),
  })

export const statsHistoryQuery = (steam64Id: string) =>
  queryOptions({
    queryKey: statsKeys.history(steam64Id),
    queryFn: ({ signal }) => getStatsHistory(steam64Id, signal),
  })
