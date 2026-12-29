import type { DemoUploadedEvent } from 'contracts';

const STEAM64_ID = /^7656119\d{10}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/**
 * Checks an incoming demo.uploaded. The object key must be exactly the one that belongs to this demo
 * and player, so a wrong message can never make the parser read another player's file.
 */
export function isDemoUploaded(event: unknown): event is DemoUploadedEvent {
  const e = event as DemoUploadedEvent | null | undefined;
  return (
    typeof e === 'object' &&
    e !== null &&
    typeof e.demoId === 'string' &&
    UUID.test(e.demoId) &&
    typeof e.steam64Id === 'string' &&
    STEAM64_ID.test(e.steam64Id) &&
    e.objectKey === `${e.steam64Id}/${e.demoId}.dem` &&
    isIsoDate(e.occurredAt) &&
    (e.playedAt === undefined || isIsoDate(e.playedAt))
  );
}

/** For log lines about an invalid message: its eventId if it has one, nothing else from it. */
export function eventIdOf(event: unknown): string {
  const id = (event as { eventId?: unknown } | null | undefined)?.eventId;
  return typeof id === 'string' ? id.slice(0, 64) : 'unknown';
}
