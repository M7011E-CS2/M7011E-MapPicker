import type { MapStats, Match } from './api/stats'

// Pure helpers for the Maps page: no React, no fetching.

/**
 * A map needs at least this many matches to be ranked. Without a minimum, a lucky 2–1 record
 * (67%) would beat a solid 26–15 over 42 matches (62%), and the recommendation would be noise.
 */
export const MIN_MATCHES = 10

/** `de_dust2` → "Dust II", `de_inferno` → "Inferno", `cs_office` → "Office". */
export function mapLabel(mapName: string): string {
  if (mapName === 'de_dust2') {
    return 'Dust II'
  }
  const words = mapName
    .replace(/^(de|cs|ar)_/, '')
    .split('_')
    .filter(word => word !== '')
  return words.map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

/**
 * Splits maps into `ranked` (at least MIN_MATCHES, best win rate first; more matches wins a
 * tie) and `unranked` (the rest, in the order given).
 */
export function rankMaps(maps: MapStats[]): { ranked: MapStats[]; unranked: MapStats[] } {
  const ranked = maps
    .filter(map => map.matches >= MIN_MATCHES)
    .sort((a, b) => b.winrate - a.winrate || b.matches - a.matches)
  const unranked = maps.filter(map => map.matches < MIN_MATCHES)
  return { ranked, unranked }
}

/** Shown instead of a number we don't have. */
export const NO_VALUE = '–'

/**
 * Leetify Rating for display. The API sends Leetify's raw value (e.g. 0.0712); Leetify's own app
 * shows the same rating as "+7.12", so multiply by 100, with a sign and two decimals.
 * null or undefined (e.g. an older stats-service) gives "–", never "NaN".
 */
export function formatRating(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return NO_VALUE
  }
  const hundredths = Math.round(value * 10_000) / 100 // e.g. 0.07124 → 7.12
  if (hundredths === 0) {
    return '0.00'
  }
  // A real minus sign (−), like the mockups, not a hyphen.
  return `${hundredths > 0 ? '+' : '−'}${Math.abs(hundredths).toFixed(2)}`
}

/** Axis tick for a rating axis (× 100 units): "+4", "0", "−2" (real minus sign). */
export function formatSignedTick(value: number): string {
  if (value > 0) return `+${value}`
  if (value < 0) return `−${Math.abs(value)}`
  return '0'
}

/** A date like "30 Dec 2026" (order and month name follow the browser's language). */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The player's numbers over all maps. null = no data for that number. */
export interface OverallStats {
  winrate: number | null
  kd: number | null
  averageLeetifyRating: number | null
  averageDamagePerRound: number | null
  headshotPercentage: number | null
}

/**
 * Weighted average of `value` over the maps, skipping maps where the value or the weight is
 * missing (null or undefined) or the weight is 0. null when no map is left.
 */
function weightedAverage(
  maps: MapStats[],
  value: (map: MapStats) => number | null | undefined,
  weight: (map: MapStats) => number | null | undefined,
): number | null {
  let sum = 0
  let totalWeight = 0
  for (const map of maps) {
    const v = value(map)
    const w = weight(map)
    if (v === null || v === undefined || w === null || w === undefined || w <= 0) continue
    sum += v * w
    totalWeight += w
  }
  return totalWeight > 0 ? sum / totalWeight : null
}

/**
 * The player's numbers over all maps, for "53% on all maps" on the map details page.
 * - Win rate: all wins / all matches. K/D: all kills / all deaths.
 * - Average Leetify Rating and ADR: weighted by each map's rounds. The rating is exact, because
 *   the per-map averages are already weighted by rounds.
 * - HS%: weighted by each map's kills.
 * ADR and HS% are close approximations: stats-service computes them per map only from matches
 * that have the detail data (older imports lack it), while the weights here count all of them.
 */
export function overallStats(maps: MapStats[]): OverallStats {
  const matches = maps.reduce((sum, map) => sum + map.matches, 0)
  const wins = maps.reduce((sum, map) => sum + map.wins, 0)
  const kills = maps.reduce((sum, map) => sum + map.kills, 0)
  const deaths = maps.reduce((sum, map) => sum + map.deaths, 0)
  return {
    winrate: matches > 0 ? wins / matches : null,
    kd: deaths > 0 ? kills / deaths : null,
    averageLeetifyRating: weightedAverage(maps, map => map.averageLeetifyRating, map => map.rounds),
    averageDamagePerRound: weightedAverage(maps, map => map.averageDamagePerRound, map => map.rounds),
    headshotPercentage: weightedAverage(maps, map => map.headshotPercentage, map => map.kills),
  }
}

// ---- Helpers for the match tables (MapMatchTable and MatchTable) ----

/** A time like "21:40" (12- or 24-hour, as the browser's language prefers). */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

/** A count that may be missing (older imports lack the detail fields). */
export function formatCount(value: number | null): string {
  return value === null ? NO_VALUE : String(value)
}

/** Headshot kills / kills for one match, from the raw counts. */
export function formatMatchHeadshots(match: Match): string {
  if (match.headshotKills === null || match.kills === 0) return NO_VALUE
  return `${Math.round((match.headshotKills / match.kills) * 100)}%`
}

/** Leetify's damage per round for one match. */
export function formatMatchAdr(match: Match): string {
  return match.damagePerRound === null ? NO_VALUE : match.damagePerRound.toFixed(1)
}

/** The word and text colour for a match result. The word is always shown, not only the colour. */
export const MATCH_RESULT = {
  win: { word: 'Win', className: 'text-success' },
  loss: { word: 'Loss', className: 'text-danger' },
  tie: { word: 'Tie', className: 'text-muted' },
} as const

/** Where the match was played: `matchmaking` → "Matchmaking", `faceit` → "FACEIT", else capitalised. */
export function formatDataSource(dataSource: string): string {
  if (dataSource === 'matchmaking') return 'Matchmaking'
  if (dataSource === 'faceit') return 'FACEIT'
  return dataSource.charAt(0).toUpperCase() + dataSource.slice(1)
}

/** Matches and results, summed over all maps, or over one map when `mapName` is given. */
export function matchTotals(
  maps: MapStats[],
  mapName: string | null,
): { matches: number; wins: number; losses: number; ties: number } {
  const chosen = mapName === null ? maps : maps.filter(map => map.mapName === mapName)
  return {
    matches: chosen.reduce((sum, map) => sum + map.matches, 0),
    wins: chosen.reduce((sum, map) => sum + map.wins, 0),
    losses: chosen.reduce((sum, map) => sum + map.losses, 0),
    ties: chosen.reduce((sum, map) => sum + map.ties, 0),
  }
}

/**
 * Joins the pages of the match list into one list, keeping the first copy of each matchId.
 * Duplicates happen when an import finishes while the list is open: new matches push older
 * ones further down, so a match from page 1 can come back again at the top of page 2.
 */
export function joinMatchPages(pages: Match[][]): Match[] {
  const seen = new Set<string>()
  const result: Match[] = []
  for (const page of pages) {
    for (const match of page) {
      if (seen.has(match.matchId)) continue
      seen.add(match.matchId)
      result.push(match)
    }
  }
  return result
}
