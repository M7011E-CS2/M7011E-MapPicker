import { queryOptions } from '@tanstack/react-query'
import { apiFetch } from './client'

// TODO(demo): REDO THIS FLOW. The frontend reads Leetify data straight from leetify-service
// only for the demo. Real flow: POST to user-service ("Import" button) → import.requested event
// → leetify-service → profile.imported event → stored by user-/stats-service → read from there.
// Delete this file and the /api/leetify proxy when that exists.

/** Null = the player has no rank there (e.g. never played Premier, no FACEIT account). */
export interface PlayerRanks {
  premier: number | null
  faceit: number | null
  faceitElo: number | null
  leetify: number | null
}

/** Shape returned by leetify-service GET /players/:steam64Id/profile. */
export interface PlayerProfile {
  name: string
  winrate: number // 0–1
  totalMatches: number
  ranks: PlayerRanks
}

/** A Steam64 ID is exactly 17 digits. Same rule as the backend DTO. */
export const STEAM64_ID_PATTERN = /^\d{17}$/

export const leetifyKeys = {
  all: ['leetify'] as const,
  profile: (steam64Id: string) => [...leetifyKeys.all, 'profile', steam64Id] as const,
}

export function getPlayerProfile(steam64Id: string, signal?: AbortSignal): Promise<PlayerProfile> {
  // encodeURIComponent: never put raw user input into a URL path.
  return apiFetch<PlayerProfile>(`/leetify/players/${encodeURIComponent(steam64Id)}/profile`, { signal })
}

export const playerProfileQuery = (steam64Id: string) =>
  queryOptions({
    queryKey: leetifyKeys.profile(steam64Id),
    queryFn: ({ signal }) => getPlayerProfile(steam64Id, signal),
  })
