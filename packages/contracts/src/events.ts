export const EXCHANGE = 'mappick.events';
export const DEAD_LETTER_EXCHANGE = 'mappick.dlx';
export const DEAD_LETTER_QUEUE = 'mappick.dead-letters';

export const Events = {
  UserDeleted: 'user.deleted',
  ImportRequested: 'import.requested',
  ProfileImported: 'profile.imported',
  MatchesImported: 'matches.imported',
  PlayerUnlinked: 'player.unlinked',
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
 * No account is linked to this Steam64 ID any more.
 * Publisher: user-service, sent when the LAST account linked to that steam64Id
 * unlinks or is deleted. Consumer: stats-service (deletes all data for the player).
 */
export interface PlayerUnlinkedEvent extends EventEnvelope {
  steam64Id: string;   // 17 digits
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
}

/**
 * The parser started on this demo. occurredAt = the start time (demo-service uses it for the estimate).
 * Publisher: demo-parser-service. Consumer: demo-service.
 */
export interface DemoProcessingEvent extends EventEnvelope {
  demoId: string;
}

/**
 * The demo was parsed.
 * Publisher: demo-parser-service. Consumers: demo-service (status), stats-service (stats, later).
 * Stats fields will be added later as optional fields (rule 3: no breaking change).
 */
export interface DemoParsedEvent extends EventEnvelope {
  demoId: string;
  steam64Id: string;   // 17 digits
  jobMs: number;       // measured by the parser: from the start of the download to publishing
}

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
