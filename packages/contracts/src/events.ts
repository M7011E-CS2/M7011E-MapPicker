export const EXCHANGE = 'mappick.events';
export const DEAD_LETTER_EXCHANGE = 'mappick.dlx';
export const DEAD_LETTER_QUEUE = 'mappick.dead-letters';

export const Events = {
  UserDeleted: 'user.deleted',
  ImportRequested: 'import.requested',
  ProfileImported: 'profile.imported',
  MatchesImported: 'matches.imported',
  TeammatesImported: 'teammates.imported',
  PlayerLinked: 'player.linked',
  PlayerUnlinked: 'player.unlinked',
  PlayerProfileUpdated: 'player.profile_updated',
  MapWinrateUpdated: 'map_winrate.updated',
  DemoUploaded: 'demo.uploaded',
  DemoProcessing: 'demo.processing',
  DemoParsed: 'demo.parsed',
  DemoFailed: 'demo.failed',
  DemoStatusChanged: 'demo.status_changed',
} as const;

export interface EventEnvelope {
  eventId: string;     // unique per event, used to skip duplicates
  occurredAt: string;  // ISO 8601
}

export interface UserDeletedEvent extends EventEnvelope {
  userId: string;      // Keycloak sub
}

/**
 * A user linked this Steam64 ID with consent given, so stats about the player may be stored.
 * Publisher: user-service. Consumer: stats-service (keeps a list of registered players, to decide
 * whose stats from a demo it stores).
 * Pair with player.unlinked: together they say whether a Steam64 ID is registered. They can arrive
 * out of order, so consumers keep the state with the newest occurredAt.
 */
export interface PlayerLinkedEvent extends EventEnvelope {
  steam64Id: string;   // 17 digits
}

/**
 * No account is linked to this Steam64 ID any more.
 * Publisher: user-service, sent when the LAST account linked to that steam64Id
 * unlinks or is deleted. Consumer: stats-service (deletes all data for the player).
 * Pair with player.linked: a publisher must send both, or a player who links again stays unregistered.
 */
export interface PlayerUnlinkedEvent extends EventEnvelope {
  steam64Id: string;   // 17 digits
}

/**
 * How a player appears to others. Carries the whole profile, not only what changed: consumers overwrite.
 * Publisher: user-service, when the display name or the Steam64 ID changes, and on every import request (so a
 * copy that is out of date corrects itself).
 * Consumer: friend-service.
 * displayName or steam64Id null = the user withdrew consent: delete what you have.
 * Use occurredAt to skip an older event.
 */
export interface PlayerProfileUpdatedEvent extends EventEnvelope {
  userId: string;             // Keycloak sub
  steam64Id: string | null;   // 17 digits
  displayName: string | null; // chosen by the user, not unique
}

/**
 * The user clicked "Import" for the Steam64 ID they entered manually.
 * Publisher: user-service. Consumer: leetify-service.
 */
export interface ImportRequestedEvent extends EventEnvelope {
  userId: string;      // Keycloak sub
  steam64Id: string;   // 17 digits
}

/**
 * The player's Leetify profile was fetched.
 * Publisher: leetify-service. Values are Leetify's own, never recalculated.
 * Publishing it again for the same player is safe: consumers should overwrite (upsert by steam64Id).
 */
export interface ProfileImportedEvent extends EventEnvelope {
  userId: string;      // Keycloak sub of the account that requested the import
  steam64Id: string;   // 17 digits; the player the data belongs to. Consumers reject events without it.
  winrate: number;     // 0–1, e.g. 0.4333
  totalMatches: number;
  ranks: PlayerRanks;
  // Added later: optional, so consumers must accept events without it (older publishers).
  skillRatings?: SkillRatings | null; // null = Leetify sent no ratings (e.g. private profile)
}

/**
 * Leetify's profile ratings, copied as-is (each on Leetify's own scale, never rescaled).
 * null = Leetify did not send that rating.
 */
export interface SkillRatings {
  aim: number | null;
  positioning: number | null;
  utility: number | null;
  clutch: number | null;
  opening: number | null;
  ctLeetify: number | null;  // Leetify rating on the CT side
  tLeetify: number | null;   // Leetify rating on the T side
}

/**
 * The player's recent matches were fetched from Leetify.
 * Publisher: leetify-service (right after profile.imported). Consumer: stats-service.
 * A finished match never changes, so consumers store each (steam64Id, matchId) once and skip duplicates.
 */
export interface MatchesImportedEvent extends EventEnvelope {
  userId: string;            // Keycloak sub of the account that requested the import
  steam64Id: string;         // 17 digits; the player the matches belong to. Consumers reject events without it.
  matches: ImportedMatch[];
}

/**
 * Who the player recently played with, counted by Leetify.
 * Publisher: leetify-service, after every profile import. Consumer: friend-service.
 * Most of these people never agreed to anything: consumers may only store those who use the feature,
 * and must never log the others. Carries the full current list, so consumers overwrite what they have.
 */
export interface TeammatesImportedEvent extends EventEnvelope {
  userId: string;      // Keycloak sub of the account that requested the import
  steam64Id: string;   // 17 digits; the player the list belongs to
  teammates: { steam64Id: string; matches: number }[]; // [] = none
}

/** One match from the player's point of view. Values are Leetify's own, never recalculated. */
export interface ImportedMatch {
  matchId: string;           // Leetify's match id
  finishedAt: string;        // ISO 8601
  mapName: string;           // e.g. "de_inferno"
  dataSource: string;        // e.g. "matchmaking", "faceit"
  outcome: MatchOutcome;     // from the player's team's point of view
  roundsWon: number;
  roundsLost: number;
  kills: number;
  deaths: number;
  leetifyRating: number;     // Leetify's rating for this match, as-is
  // Added later: optional, so consumers must accept matches without them (older publishers).
  assists?: number;
  headshotKills?: number;
  totalDamage?: number;
  damagePerRound?: number;   // Leetify's dpr, as-is
  roundsSurvived?: number;
  mvps?: number;
  multi3k?: number;          // rounds with exactly 3 kills
  multi4k?: number;
  multi5k?: number;
  ctLeetifyRating?: number | null; // null = Leetify has no CT/T split for this match
  tLeetifyRating?: number | null;
}

export type MatchOutcome = 'win' | 'loss' | 'tie';

/** null = the player has no rank there (e.g. never played Premier, no FACEIT account). */
export interface PlayerRanks {
  premier: number | null;    // CS2 Premier rating, e.g. 26235
  faceit: number | null;     // FACEIT level 1–10
  faceitElo: number | null;  // FACEIT Elo, e.g. 3555
  leetify: number | null;    // Leetify rating, e.g. 2.68
  // Added later: optional, so consumers must accept events without them (older publishers).
  wingman?: number | null;   // Wingman rank
  renown?: number | null;    // Renown rank
  competitive?: CompetitiveRank[]; // Competitive (non-Premier) rank per map; [] = none
}

export interface CompetitiveRank {
  mapName: string;           // e.g. "de_inferno"
  rank: number;              // CS2 Competitive skill group, as Leetify reports it
}

/**
 * A player's per-map win/loss record changed (new matches were stored).
 * Publisher: stats-service, after every successful matches.imported. Consumer: recommendation-service.
 * Carries counts, not a rate: the consumer computes winrate as wins / matches.
 * Carries the player's FULL current per-map totals, not only what changed: consumers overwrite
 * what they have for this steam64Id. A duplicate is harmless; use occurredAt to skip an older event.
 */
export interface MapWinrateUpdatedEvent extends EventEnvelope {
  steam64Id: string;         // 17 digits; the player the stats belong to
  maps: MapStatsSnapshot[];  // most played map first; [] = no matches stored
}

/** The player's totals on one map, counted by stats-service from the stored match outcomes. */
export interface MapStatsSnapshot {
  mapName: string;           // e.g. "de_inferno"
  matches: number;           // wins + losses + ties
  wins: number;
  losses: number;
  ties: number;
}

/** Where an uploaded demo is in its life, as stored by demo-service. */
export type DemoStatus = 'PENDING' | 'QUEUED' | 'PROCESSING' | 'PARSED' | 'FAILED';

/** Why a demo failed. Always one of these short codes, never raw error text. */
export type DemoFailReason = 'INVALID_FILE' | 'INCOMPLETE' | 'PLAYER_NOT_IN_DEMO' | 'PARSER_ERROR';

/**
 * A demo file is in object storage, checked, and ready to parse.
 * Publisher: demo-service (POST /complete, or the cleanup job resending it). Consumer: demo-parser-service.
 * The same demoId can arrive more than once (a resend after a failed publish):
 * consumers skip a demoId they have already handled.
 */
export interface DemoUploadedEvent extends EventEnvelope {
  demoId: string;      // UUID, generated by demo-service
  steam64Id: string;   // 17 digits; the player who uploaded it
  objectKey: string;   // `${steam64Id}/${demoId}.dem` in the demo bucket
  sizeBytes: number;
  // Added later: optional, so consumers must accept events without it (older publishers).
  playedAt?: string;   // ISO 8601; when the match was played, from the uploaded file's modification time. Absent: use occurredAt
}

/**
 * The parser started on this demo. occurredAt = the start time (demo-service uses it for the estimate).
 * Publisher: demo-parser-service. Consumer: demo-service.
 */
export interface DemoProcessingEvent extends EventEnvelope {
  demoId: string;
}

/**
 * One player's stats in one demo. Every number is >= 0 and every field is always present.
 * "CS2's counter": the game's own scoreboard value; calculated from the events only when the
 * player is not in the demo at the end (left early).
 * Warmup never counts. A round is one round_end with a winner.
 */
export interface DemoPlayerStats {
  steam64Id: string;       // 17 digits. Never a name: names are not published
  outcome: MatchOutcome;   // roundsWon compared with roundsLost
  roundsWon: number;       // rounds the player played that their team won
  roundsLost: number;      // rounds the player played that their team lost
  kills: number;           // CS2's counter; fallback: enemies killed
  deaths: number;          // CS2's counter; fallback: every death
  assists: number;         // CS2's counter; fallback: damage and flash assists on enemies
  headshotKills: number;   // CS2's counter; fallback: enemy kills by headshot
  totalDamage: number;     // CS2's counter; fallback: health damage to enemies, capped at the health they had left
  damagePerRound: number;  // totalDamage / (roundsWon + roundsLost), 2 decimals
  roundsSurvived: number;  // rounds the player was still alive in when the round ended
  mvps: number;            // CS2's counter; fallback: round_mvp events
  multi3k: number;         // rounds with exactly 3 kills
  multi4k: number;         // rounds with exactly 4 kills
  multi5k: number;         // rounds with 5 kills (ace)
  ctRoundsWon: number;     // rounds won while playing CT
  ctRoundsLost: number;    // rounds lost while playing CT
  tRoundsWon: number;      // rounds won while playing T
  tRoundsLost: number;     // rounds lost while playing T
  ctKills: number;         // enemies killed while playing CT (always from the events)
  tKills: number;          // enemies killed while playing T (always from the events)
  openingKills: number;    // rounds where the player made the first enemy kill
  openingDeaths: number;   // rounds where the player was the victim of that first kill
  tradeKills: number;      // kills of an enemy who killed a teammate at most 5 seconds earlier
  kastRounds: number;      // rounds with a kill, an assist, survival, or a death traded within 5 seconds
  utilityDamage: number;   // CS2's counter; fallback: grenade and fire damage to enemies, capped like totalDamage
  flashAssists: number;    // enemy deaths where the player got the assist for flashing the victim
  enemiesFlashed: number;  // CS2's counter; fallback: enemies blinded by the player's flashbangs
  clutchesWon: number;     // rounds won after being the last one alive on the team against 1 or more enemies
}

/**
 * The demo was parsed.
 * Publisher: demo-parser-service. Consumers: demo-service (status), stats-service (stats).
 * The stats fields (matchKey and below) are required although they were added after jobMs: nothing
 * deployed published or consumed this event before them, so it was not a breaking change (rule 3).
 */
export interface DemoParsedEvent extends EventEnvelope {
  demoId: string;
  steam64Id: string;   // 17 digits; the uploader
  jobMs: number;       // measured by the parser: from the start of the download to publishing
  matchKey: string;    // 64 hex characters; the same match gives the same key, whoever uploaded or recorded it
  playedAt: string;    // ISO 8601; demo.uploaded's playedAt, or its occurredAt when that is absent
  mapName: string;     // e.g. "de_inferno"
  dataSource: DemoDataSource;
  /**
   * Every player who played at least one round: 1 to 10 entries, unique Steam64 IDs, the uploader
   * always included. Most of them never agreed to anything: consumers must only store players they
   * know are registered (plus the uploader), and never log the others.
   */
  players: DemoPlayerStats[];
}

/** Where the match was played, from the server name in the demo. */
export type DemoDataSource = 'matchmaking' | 'faceit' | 'other';

/** The parser gave up on this demo. Publisher: demo-parser-service. Consumer: demo-service. */
export interface DemoFailedEvent extends EventEnvelope {
  demoId: string;
  steam64Id: string;   // 17 digits
  jobMs: number;       // measured by the parser: from the start of the download to publishing
  reason: DemoFailReason;
}

/**
 * A demo's status changed. Only a notification: nothing consumes it yet
 * (a future notification-service will push it to the browser).
 * Publisher: demo-service, after every committed status change. Not sent when a row is deleted.
 */
export interface DemoStatusChangedEvent extends EventEnvelope {
  demoId: string;
  steam64Id: string;   // 17 digits; the owner, so a notifier knows whom to tell
  status: DemoStatus;
  failReason: DemoFailReason | null;  // null unless status is FAILED
}
