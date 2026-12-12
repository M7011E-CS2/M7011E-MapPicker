import type {
  CompetitiveRank,
  ImportedMatch,
  MatchesImportedEvent,
  PlayerRanks,
  PlayerUnlinkedEvent,
  ProfileImportedEvent,
  SkillRatings,
} from 'contracts';

/**
 * Checks for incoming events. Messages come from other services, so they are checked
 * before they reach the database. An invalid message can never succeed, so listeners
 * send it straight to the dead-letter queue instead of retrying.
 */

/**
 * Individual-account Steam64 IDs: 7656119 followed by 10 digits (17 in all). Used for events
 * and for the `:steam64Id` URL parameter (dto/player.params.ts). Always a string: 17 digits
 * don't fit exactly in a JS number, and the steam64_id columns are VARCHAR(17).
 */
export const STEAM64_ID = /^7656119\d{10}$/;

export function isSteam64Id(value: unknown): value is string {
  return typeof value === 'string' && STEAM64_ID.test(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

/** For fields added to the contract later: absent is fine, present must be valid. */
function isOptional<T>(value: unknown, check: (v: unknown) => v is T): boolean {
  return value === undefined || check(value);
}

function isOptionalCount(value: unknown): boolean {
  return isOptional(value, isCount);
}

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value));
}

function isOptionalNullableNumber(value: unknown): boolean {
  return isOptional(value, isNullableNumber);
}

/** Maps a player can have a Competitive rank on: far fewer than this. */
const MAX_COMPETITIVE_RANKS = 100;
/** Leetify returns tens of matches; the cap keeps one INSERT under Postgres' parameter limit. */
export const MAX_MATCHES_PER_EVENT = 1000;

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function isCompetitiveRank(value: unknown): value is CompetitiveRank {
  const c = value as CompetitiveRank | undefined;
  return typeof c === 'object' && c !== null && isNonEmptyString(c.mapName, 32) && isCount(c.rank);
}

function isCompetitiveRanks(value: unknown): value is CompetitiveRank[] {
  return Array.isArray(value) && value.length <= MAX_COMPETITIVE_RANKS && value.every(isCompetitiveRank);
}

function isRanks(value: unknown): value is PlayerRanks {
  const r = value as PlayerRanks | undefined;
  return (
    typeof r === 'object' &&
    r !== null &&
    isNullableNumber(r.premier) &&
    isNullableNumber(r.faceit) &&
    isNullableNumber(r.faceitElo) &&
    isNullableNumber(r.leetify) &&
    isOptionalNullableNumber(r.wingman) &&
    isOptionalNullableNumber(r.renown) &&
    isOptional(r.competitive, isCompetitiveRanks)
  );
}

function isSkillRatings(value: unknown): value is SkillRatings | null {
  if (value === null) return true;
  const r = value as SkillRatings | undefined;
  return (
    typeof r === 'object' &&
    r !== null &&
    isNullableNumber(r.aim) &&
    isNullableNumber(r.positioning) &&
    isNullableNumber(r.utility) &&
    isNullableNumber(r.clutch) &&
    isNullableNumber(r.opening) &&
    isNullableNumber(r.ctLeetify) &&
    isNullableNumber(r.tLeetify)
  );
}

export function isProfileImported(event: unknown): event is ProfileImportedEvent {
  const e = event as ProfileImportedEvent | undefined;
  return (
    typeof e === 'object' &&
    e !== null &&
    isSteam64Id(e.steam64Id) && // required: the key of everything stored
    isNonEmptyString(e.eventId, 64) && // key of profile_snapshots
    isIsoDate(e.occurredAt) &&
    typeof e.winrate === 'number' &&
    e.winrate >= 0 &&
    e.winrate <= 1 &&
    isCount(e.totalMatches) &&
    isRanks(e.ranks) &&
    isOptional(e.skillRatings, isSkillRatings)
  );
}

/** Lengths match the player_matches columns (match_id 64, map_name / data_source 32). */
function isImportedMatch(value: unknown): value is ImportedMatch {
  const m = value as ImportedMatch | undefined;
  return (
    typeof m === 'object' &&
    m !== null &&
    isNonEmptyString(m.matchId, 64) &&
    isIsoDate(m.finishedAt) &&
    isNonEmptyString(m.mapName, 32) &&
    isNonEmptyString(m.dataSource, 32) &&
    (m.outcome === 'win' || m.outcome === 'loss' || m.outcome === 'tie') &&
    isCount(m.roundsWon) &&
    isCount(m.roundsLost) &&
    isCount(m.kills) &&
    isCount(m.deaths) &&
    typeof m.leetifyRating === 'number' &&
    Number.isFinite(m.leetifyRating) &&
    isOptionalCount(m.assists) &&
    isOptionalCount(m.headshotKills) &&
    isOptionalCount(m.totalDamage) &&
    isOptionalNumber(m.damagePerRound) &&
    isOptionalCount(m.roundsSurvived) &&
    isOptionalCount(m.mvps) &&
    isOptionalCount(m.multi3k) &&
    isOptionalCount(m.multi4k) &&
    isOptionalCount(m.multi5k) &&
    isOptionalNullableNumber(m.ctLeetifyRating) &&
    isOptionalNullableNumber(m.tLeetifyRating)
  );
}

export function isMatchesImported(event: unknown): event is MatchesImportedEvent {
  const e = event as MatchesImportedEvent | undefined;
  return (
    typeof e === 'object' &&
    e !== null &&
    isSteam64Id(e.steam64Id) &&
    Array.isArray(e.matches) &&
    e.matches.length <= MAX_MATCHES_PER_EVENT &&
    e.matches.every(isImportedMatch)
  );
}

export function isPlayerUnlinked(event: unknown): event is PlayerUnlinkedEvent {
  const e = event as PlayerUnlinkedEvent | undefined;
  return typeof e === 'object' && e !== null && isSteam64Id(e.steam64Id);
}
