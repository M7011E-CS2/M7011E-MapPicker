import type {
  DemoFailReason,
  DemoFailedEvent,
  DemoParsedEvent,
  DemoProcessingEvent,
  PlayerUnlinkedEvent,
} from 'contracts';

/**
 * Checks for incoming events (same approach as stats-service). Messages come from other services,
 * so they are checked before they reach the database. An invalid message can never succeed, so
 * listeners send it straight to the dead-letter queue instead of retrying.
 */

/** Individual-account Steam64 IDs: 7656119 followed by 10 digits (17 in all), always a string. */
export const STEAM64_ID = /^7656119\d{10}$/;

/** demo ids are UUIDs made by demo-service (the id column is UUID: anything else would fail in SQL). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** job_ms is an INTEGER column. */
const MAX_JOB_MS = 2_147_483_647;

export const DEMO_FAIL_REASONS: readonly DemoFailReason[] = ['INVALID_FILE', 'INCOMPLETE', 'PLAYER_NOT_IN_DEMO', 'PARSER_ERROR'];

export function isSteam64Id(value: unknown): value is string {
  return typeof value === 'string' && STEAM64_ID.test(value);
}

function isDemoId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isJobMs(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_JOB_MS;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** occurredAt is required here: it is stored as parse_started_at. */
export function isDemoProcessing(event: unknown): event is DemoProcessingEvent {
  return isObject(event) && isDemoId(event.demoId) && isIsoDate(event.occurredAt);
}

/**
 * Only the fields this service uses. The stats are checked by stats-service, so the type says
 * exactly what was checked here and nothing more.
 */
export function isDemoParsed(event: unknown): event is Pick<DemoParsedEvent, 'demoId' | 'steam64Id' | 'jobMs'> {
  return isObject(event) && isDemoId(event.demoId) && isSteam64Id(event.steam64Id) && isJobMs(event.jobMs);
}

/** reason must be one of the short codes: never store raw error text. */
export function isDemoFailed(event: unknown): event is DemoFailedEvent {
  return (
    isObject(event) &&
    isDemoId(event.demoId) &&
    isSteam64Id(event.steam64Id) &&
    isJobMs(event.jobMs) &&
    DEMO_FAIL_REASONS.includes(event.reason as DemoFailReason)
  );
}

export function isPlayerUnlinked(event: unknown): event is PlayerUnlinkedEvent {
  return isObject(event) && isSteam64Id(event.steam64Id);
}

/** For log lines about an invalid message: its eventId if it has one, nothing else from it. */
export function eventIdOf(event: unknown): string {
  const id = isObject(event) ? event.eventId : undefined;
  return typeof id === 'string' ? id.slice(0, 64) : 'unknown';
}
