import { createHash } from 'node:crypto';

/** The side that won a round. */
export type Side = 'T' | 'CT';

/**
 * Identifies the match itself, not the file: two recordings of the same match (the server's and a
 * player's own, or .dem and .dem.zst) give the same key, so stats-service stores it once per player.
 *
 * SHA-256 (hex) of `<map>|<sorted Steam64 IDs, comma-separated>|<winner of each round, comma-separated>`.
 * The server name is left out on purpose: a player's own recording may name it differently.
 * Sorting makes the order in which players appear in the file irrelevant.
 */
export function matchKey(mapName: string, steam64Ids: string[], roundWinners: Side[]): string {
  const players = [...steam64Ids].sort().join(',');
  return createHash('sha256').update(`${mapName}|${players}|${roundWinners.join(',')}`).digest('hex');
}
