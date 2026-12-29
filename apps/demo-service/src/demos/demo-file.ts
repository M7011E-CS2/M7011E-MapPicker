import { createZstdDecompress } from 'node:zlib';

/**
 * Facts about a CS2 demo file, used by the upload route (size limits),
 * the /complete check (header) and storage (object key).
 */

/** Largest upload accepted: 500 MiB, compressed or not (the size of the uploaded file). The signed upload link is bound to the declared size. */
export const MAX_DEMO_BYTES = 500 * 1024 * 1024;

/** Smallest demo accepted: 1 KiB. Anything smaller cannot be a real match. */
export const MIN_DEMO_BYTES = 1024;

/** Every CS2 demo starts with these 8 bytes: "PBDEMS2" and a zero byte. */
const DEMO_HEADER = Buffer.from('PBDEMS2\0', 'latin1');

export const DEMO_HEADER_LENGTH = DEMO_HEADER.length;

/** Every Zstandard file (.zst) starts with these 4 bytes. FACEIT serves its demos as .dem.zst. */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/**
 * How many bytes /complete reads from the start of the file: 256 KiB. Zstandard unpacks block by
 * block (at most 128 KiB each), so this always holds the whole first block.
 */
export const DETECT_BYTES = 256 * 1024;

/**
 * Where a demo lives in the bucket. Always built, never stored (the table has no object_key column).
 * The name always ends in .dem, but the content may be Zstandard-compressed: the parser detects that
 * from the bytes, so the key never depends on what the browser called the file.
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

/** True if `bytes` starts with the Zstandard magic number. */
export function isZstd(bytes: Uint8Array): boolean {
  return bytes.length >= ZSTD_MAGIC.length && ZSTD_MAGIC.equals(bytes.subarray(0, ZSTD_MAGIC.length));
}

/**
 * True if the file is a CS2 demo, plain or Zstandard-compressed. `start` is the beginning of the
 * file (DETECT_BYTES, or all of it when smaller).
 */
export async function isDemoFile(start: Uint8Array): Promise<boolean> {
  if (isDemoHeader(start)) return true;
  return isZstd(start) && isDemoHeader(await unpackStart(start, DEMO_HEADER_LENGTH));
}

/**
 * Unpacks the beginning of a Zstandard file and stops once `wanted` bytes are out, so a file that
 * unpacks to gigabytes costs nothing here. Never rejects: the slice normally ends in the middle of
 * the file, which may be reported as an error. What came out before it is all that is needed.
 */
function unpackStart(slice: Uint8Array, wanted: number): Promise<Buffer> {
  return new Promise((resolve) => {
    const unzip = createZstdDecompress();
    const chunks: Buffer[] = [];
    let length = 0;
    const finish = () => {
      resolve(Buffer.concat(chunks));
      unzip.destroy();
    };
    unzip.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      length += chunk.length;
      if (length >= wanted) finish();
    });
    unzip.on('end', finish);
    unzip.on('error', finish);
    unzip.end(slice);
  });
}
