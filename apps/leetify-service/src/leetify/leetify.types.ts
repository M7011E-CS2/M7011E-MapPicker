/**
 * Response types for the Leetify public API (https://api-public-docs.cs-prod.leetify.com/swagger.json).
 * Only the fields we use are listed; Leetify returns more. These are Leetify's shapes, not our
 * events, so they live in this service and not in packages/contracts.
 *
 * Leetify guidelines: never rename, rescale or recalculate their metrics (e.g. leetify_rating).
 */

/** GET /v3/profile?steam64_id=... */
export interface LeetifyProfile {
  steam64_id: string;
  name: string;
  privacy_mode: string;
  winrate: number;
  total_matches: number;
  ranks: LeetifyRanks;
  rating?: LeetifyRating; // may be missing (e.g. private profile)
  recent_matches: LeetifyRecentMatch[];
  recent_teammates?: LeetifyTeammate[]; // may be missing (e.g. private profile)
}

/** Someone the player recently played with. */
export interface LeetifyTeammate {
  steam64_id: string;
  recent_matches_count: number;
}

/** Leetify's profile ratings, each on Leetify's own scale. Never rescale. */
export interface LeetifyRating {
  aim?: number | null;
  positioning?: number | null;
  utility?: number | null;
  clutch?: number | null;
  opening?: number | null;
  ct_leetify?: number | null;
  t_leetify?: number | null;
}

/**
 * Ranks as Leetify reports them. Every value is null when the player has no rank there
 * (e.g. never played Premier or has no FACEIT account). Show them as-is, never rescale.
 */
export interface LeetifyRanks {
  leetify: number | null; // Leetify rating, e.g. 2.68
  premier: number | null; // CS2 Premier rating, e.g. 26235
  faceit: number | null; // FACEIT level 1–10
  faceit_elo: number | null; // FACEIT Elo, e.g. 3555
  wingman?: number | null;
  renown?: number | null;
  competitive?: LeetifyCompetitiveRank[]; // per map
}

export interface LeetifyCompetitiveRank {
  map_name: string;
  rank: number;
}

export interface LeetifyRecentMatch {
  id: string;
  finished_at: string; // ISO 8601
  data_source: string; // e.g. "matchmaking", "faceit"
  outcome: string; // e.g. "win"
  map_name: string; // e.g. "de_inferno"
  leetify_rating: number;
  score: [number, number];
}

/** Element of GET /v3/profile/matches, and the body of GET /v2/matches/{gameId}. */
export interface LeetifyMatch {
  id: string;
  finished_at: string; // ISO 8601
  data_source: string;
  map_name: string;
  has_banned_player: boolean;
  team_scores: LeetifyTeamScore[]; // always 2 entries
  // /v3/profile/matches: only the requested player's entry (1 item).
  // /v2/matches/{gameId}: one entry per player in the match (10 items).
  stats: LeetifyPlayerStats[];
}

export interface LeetifyTeamScore {
  team_number: number;
  score: number;
}

export interface LeetifyPlayerStats {
  steam64_id: string;
  name: string;
  initial_team_number: number; // compare with team_scores[].team_number to find the player's team
  rounds_won: number;
  rounds_lost: number;
  total_kills: number;
  total_deaths: number;
  leetify_rating: number;
  // Optional in our type: we never fail an import because Leetify left one out.
  total_assists?: number;
  total_hs_kills?: number;
  total_damage?: number;
  dpr?: number;
  rounds_survived?: number;
  mvps?: number;
  multi3k?: number;
  multi4k?: number;
  multi5k?: number;
  ct_leetify_rating?: number | null;
  t_leetify_rating?: number | null;
}
