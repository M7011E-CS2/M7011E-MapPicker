import type { MapStats } from './api/stats'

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
