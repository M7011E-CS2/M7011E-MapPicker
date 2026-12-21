/**
 * Facts about a CS2 demo file, used by the upload route (size limits),
 * the /complete check (header) and storage (object key).
 */

/** Largest demo accepted: 500 MiB. The signed upload link is bound to the declared size. */
export const MAX_DEMO_BYTES = 500 * 1024 * 1024;

/** Smallest demo accepted: 1 KiB. Anything smaller cannot be a real match. */
export const MIN_DEMO_BYTES = 1024;

/** Every CS2 demo starts with these 8 bytes: "PBDEMS2" and a zero byte. */
const DEMO_HEADER = Buffer.from('PBDEMS2\0', 'latin1');

/** How many bytes /complete reads from the start of the file (Range: bytes=0-7). */
export const DEMO_HEADER_LENGTH = DEMO_HEADER.length;

/**
 * Where a demo lives in the bucket. Always built, never stored (the table has no object_key column).
 * Both parts are trusted: steam64Id comes from the verified token, demoId is a UUID the service made.
 */
export function demoKey(steam64Id: string, demoId: string): string {
  return `${steam64Id}/${demoId}.dem`;
}

/** True if `bytes` starts with the CS2 demo header. Fewer than 8 bytes → false. */
export function isDemoHeader(bytes: Uint8Array): boolean {
  if (bytes.length < DEMO_HEADER_LENGTH) return false;
  return DEMO_HEADER.equals(bytes.subarray(0, DEMO_HEADER_LENGTH));
}
