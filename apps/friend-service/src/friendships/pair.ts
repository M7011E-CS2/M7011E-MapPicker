/**
 * Puts two user ids in the order the friendships table uses: the smaller one is userA.
 * Every lookup goes through here, so A-B and B-A always find the same row. Lowercase first, because
 * an id from the URL may be in capitals; then comparing strings gives the same order as Postgres.
 */
export function toPair(userId: string, otherUserId: string): { userA: string; userB: string } {
  const a = userId.toLowerCase();
  const b = otherUserId.toLowerCase();
  return a < b ? { userA: a, userB: b } : { userA: b, userB: a };
}
