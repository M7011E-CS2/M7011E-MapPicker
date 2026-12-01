export const EXCHANGE = 'mappick.events';
export const DEAD_LETTER_EXCHANGE = 'mappick.dlx';
export const DEAD_LETTER_QUEUE = 'mappick.dead-letters';

export const Events = {
  UserDeleted: 'user.deleted',
  StatsImported: 'stats.imported'
} as const;

export interface EventEnvelope {
  eventId: string;     // unique per event, used to skip duplicates
  occurredAt: string;  // ISO 8601
}

export interface UserDeletedEvent extends EventEnvelope {
  userId: string;      // Keycloak sub
}

// Todo change for what we get from leetify
export interface StatsImportedEvent extends EventEnvelope {
  userId: string;   // Keycloak sub of the player
  matchId: string;  // the match's id at Leetify; same for every player in it
}