import type { PlayerRanks } from 'contracts';

/** Body of GET /players/:steam64Id/profile. Same fields as ProfileImportedEvent, plus the name. */
export interface PlayerProfileResponse {
  name: string; // Steam/Leetify display name; passed through, never stored
  winrate: number; // 0–1
  totalMatches: number;
  ranks: PlayerRanks;
}
