import type { MapStatsSnapshot, MapWinrateUpdatedEvent, PlayerUnlinkedEvent } from 'contracts';

/**
 * Checks for incoming events. Messages come from other services, so they are checked before
 * anything reaches Redis. An invalid message can never succeed, so the listener sends it
 * straight to the dead-letter queue instead of retrying.
 */

/** Individual-account Steam64 IDs: 7656119 followed by 10 digits. Same rule as stats-service. */
const STEAM64_ID = /^7656119\d{10}$/;

function isSteam64Id(value: unknown): value is string {
  return typeof value === 'string' && STEAM64_ID.test(value);
}

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isMapStats(value: unknown): value is MapStatsSnapshot {
  const m = value as MapStatsSnapshot | null;
  return (
    typeof m === 'object' &&
    m !== null &&
    isNonEmptyString(m.mapName) &&
    m.mapName.length <= 32 &&
    isCount(m.matches) &&
    isCount(m.wins) &&
    isCount(m.losses) &&
    isCount(m.ties) &&
    m.wins + m.losses + m.ties === m.matches
  );
}

/** occurredAt orders the snapshots, so it must be a real date. */
function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

export function isMapWinrateUpdated(value: unknown): value is MapWinrateUpdatedEvent {
  const e = value as MapWinrateUpdatedEvent | null;
  return (
    typeof e === 'object' &&
    e !== null &&
    isNonEmptyString(e.eventId) &&
    isIsoDate(e.occurredAt) &&
    isSteam64Id(e.steam64Id) &&
    Array.isArray(e.maps) &&
    e.maps.every(isMapStats)
  );
}

export function isPlayerUnlinked(value: unknown): value is PlayerUnlinkedEvent {
  const e = value as PlayerUnlinkedEvent | null;
  return typeof e === 'object' && e !== null && isNonEmptyString(e.eventId) && isSteam64Id(e.steam64Id);
}
