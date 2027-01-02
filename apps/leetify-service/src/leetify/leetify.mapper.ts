import type { ImportedMatch, MatchOutcome, PlayerRanks, SkillRatings, TeammatesImportedEvent } from 'contracts';
import type { LeetifyMatch, LeetifyRanks, LeetifyRating, LeetifyTeammate } from './leetify.types.js';

/** A Steam64 ID is exactly 17 digits. */
export const STEAM64_ID = /^\d{17}$/;

/**
 * Leetify's snake_case ranks → our camelCase PlayerRanks (packages/contracts).
 * Values are copied as-is: Leetify's guidelines forbid rescaling or recalculating them.
 * Shared by the import listener and the players endpoint so both always return the same shape.
 */
export function toPlayerRanks(ranks: LeetifyRanks): PlayerRanks {
  return {
    premier: ranks.premier,
    faceit: ranks.faceit,
    faceitElo: ranks.faceit_elo,
    leetify: ranks.leetify,
    wingman: ranks.wingman ?? null,
    renown: ranks.renown ?? null,
    competitive: (ranks.competitive ?? []).map((c) => ({ mapName: c.map_name, rank: c.rank })),
  };
}

/** Leetify's profile ratings → SkillRatings, as-is. null when Leetify sent none. */
export function toSkillRatings(rating: LeetifyRating | undefined | null): SkillRatings | null {
  if (!rating) return null;
  return {
    aim: rating.aim ?? null,
    positioning: rating.positioning ?? null,
    utility: rating.utility ?? null,
    clutch: rating.clutch ?? null,
    opening: rating.opening ?? null,
    ctLeetify: rating.ct_leetify ?? null,
    tLeetify: rating.t_leetify ?? null,
  };
}

/**
 * Leetify's recent teammates → the list in teammates.imported. [] when Leetify sent none.
 * Entries without a valid Steam64 ID or a positive whole count are skipped: one bad entry must not
 * stop the import. Skipped silently, because these people never agreed to be in our logs.
 */
export function toTeammates(teammates: LeetifyTeammate[] | undefined | null): TeammatesImportedEvent['teammates'] {
  return (teammates ?? [])
    .filter((t) => STEAM64_ID.test(t.steam64_id) && Number.isInteger(t.recent_matches_count) && t.recent_matches_count > 0)
    .map((t) => ({ steam64Id: t.steam64_id, matches: t.recent_matches_count }));
}

/**
 * One Leetify match → ImportedMatch (packages/contracts), from the given player's point of view.
 *
 * The outcome is not a Leetify score: it is read from the final team scores
 * (the player's team = their `initial_team_number`). Rating, kills etc. are copied as-is.
 *
 * Returns null when the match cannot be described for this player (their stats entry or
 * a team score is missing). The caller skips those matches instead of failing the import.
 */
export function toImportedMatch(match: LeetifyMatch, steam64Id: string): ImportedMatch | null {
  const player = match.stats?.find((s) => s.steam64_id === steam64Id);
  if (!player) return null;

  const ownTeam = match.team_scores?.find((t) => t.team_number === player.initial_team_number);
  const otherTeam = match.team_scores?.find((t) => t.team_number !== player.initial_team_number);
  if (!ownTeam || !otherTeam) return null;

  return {
    matchId: match.id,
    finishedAt: match.finished_at,
    mapName: match.map_name,
    dataSource: match.data_source,
    outcome: toOutcome(ownTeam.score, otherTeam.score),
    roundsWon: player.rounds_won,
    roundsLost: player.rounds_lost,
    kills: player.total_kills,
    deaths: player.total_deaths,
    leetifyRating: player.leetify_rating,
    assists: player.total_assists,
    headshotKills: player.total_hs_kills,
    totalDamage: player.total_damage,
    damagePerRound: player.dpr,
    roundsSurvived: player.rounds_survived,
    mvps: player.mvps,
    multi3k: player.multi3k,
    multi4k: player.multi4k,
    multi5k: player.multi5k,
    ctLeetifyRating: player.ct_leetify_rating ?? null,
    tLeetifyRating: player.t_leetify_rating ?? null,
  };
}

function toOutcome(ownScore: number, otherScore: number): MatchOutcome {
  if (ownScore > otherScore) return 'win';
  if (ownScore < otherScore) return 'loss';
  return 'tie';
}
