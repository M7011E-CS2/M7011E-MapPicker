export const EXCHANGE = 'mappick.events';
export const DEAD_LETTER_EXCHANGE = 'mappick.dlx';
export const DEAD_LETTER_QUEUE = 'mappick.dead-letters';

export const Events = {
  UserDeleted: 'user.deleted',
  ImportRequested: 'import.requested',
  ProfileImported: 'profile.imported',
} as const;

export interface EventEnvelope {
  eventId: string;     // unique per event, used to skip duplicates
  occurredAt: string;  // ISO 8601
}

export interface UserDeletedEvent extends EventEnvelope {
  userId: string;      // Keycloak sub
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
 * Publishing it again for the same user is safe: consumers should overwrite (upsert by userId).
 */
export interface ProfileImportedEvent extends EventEnvelope {
  userId: string;      // Keycloak sub
  winrate: number;     // 0–1, e.g. 0.4333
  totalMatches: number;
  ranks: PlayerRanks;
}

/** null = the player has no rank there (e.g. never played Premier, no FACEIT account). */
export interface PlayerRanks {
  premier: number | null;    // CS2 Premier rating, e.g. 26235
  faceit: number | null;     // FACEIT level 1–10
  faceitElo: number | null;  // FACEIT Elo, e.g. 3555
  leetify: number | null;    // Leetify rating, e.g. 2.68
}