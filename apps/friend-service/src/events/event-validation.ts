import type { PlayerProfileUpdatedEvent, TeammatesImportedEvent, UserDeletedEvent } from 'contracts';

/**
 * Checks for incoming events. Messages come from other services, so they are checked before they
 * reach the database. An invalid message can never succeed, so listeners send it straight to the
 * dead-letter queue instead of retrying.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Individual-account Steam64 IDs: 7656119 followed by 10 digits. Same rule as user-service. */
const STEAM64_ID = /^7656119\d{10}$/;
/** Size of the display_name column. */
const MAX_DISPLAY_NAME = 24;
/** Largest value in the teammates.matches column. */
const MAX_INTEGER = 2_147_483_647;

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function isSteam64Id(value: unknown): value is string {
  return typeof value === 'string' && STEAM64_ID.test(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/** user-service has already checked which characters are allowed. Here it only has to fit. */
function isDisplayName(value: unknown): value is string {
  // Array.from counts characters like Postgres does; value.length counts some of them twice.
  return typeof value === 'string' && value.length > 0 && Array.from(value).length <= MAX_DISPLAY_NAME;
}

/** null is valid and means "delete what you have". A missing field is not: it must not delete anyone. */
export function isPlayerProfileUpdated(event: unknown): event is PlayerProfileUpdatedEvent {
  const e = event as PlayerProfileUpdatedEvent | undefined;
  return (
    typeof e === 'object' &&
    e !== null &&
    isUuid(e.userId) &&
    isIsoDate(e.occurredAt) &&
    (e.steam64Id === null || isSteam64Id(e.steam64Id)) &&
    (e.displayName === null || isDisplayName(e.displayName))
  );
}

export function isUserDeleted(event: unknown): event is UserDeletedEvent {
  const e = event as UserDeletedEvent | undefined;
  return typeof e === 'object' && e !== null && isUuid(e.userId) && isIsoDate(e.occurredAt);
}

/**
 * For a teammate, any 17 digits are fine: an ID that belongs to no member is dropped anyway, and one
 * unusual entry must not stop the whole import.
 */
function isTeammate(value: unknown): value is TeammatesImportedEvent['teammates'][number] {
  const t = value as TeammatesImportedEvent['teammates'][number] | undefined;
  return (
    typeof t === 'object' &&
    t !== null &&
    typeof t.steam64Id === 'string' &&
    /^\d{17}$/.test(t.steam64Id) &&
    Number.isInteger(t.matches) &&
    t.matches > 0 &&
    t.matches <= MAX_INTEGER
  );
}

export function isTeammatesImported(event: unknown): event is TeammatesImportedEvent {
  const e = event as TeammatesImportedEvent | undefined;
  return (
    typeof e === 'object' &&
    e !== null &&
    isUuid(e.userId) &&
    isSteam64Id(e.steam64Id) &&
    Array.isArray(e.teammates) &&
    e.teammates.every(isTeammate)
  );
}
