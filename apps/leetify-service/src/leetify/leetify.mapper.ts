import type { PlayerRanks } from 'contracts';
import type { LeetifyRanks } from './leetify.types.js';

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
  };
}
