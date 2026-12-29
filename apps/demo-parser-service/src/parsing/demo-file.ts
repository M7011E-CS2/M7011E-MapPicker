import { createReadStream, createWriteStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createZstdDecompress } from 'node:zlib';
import type { DemoFailReason } from 'contracts';

/** Every CS2 demo starts with "PBDEMS2" and a zero byte. */
const DEMO_HEADER = Buffer.from('PBDEMS2\0', 'latin1');
/** Every Zstandard file (.zst) starts with these 4 bytes. */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/** The uploaded file can never be parsed. Carries only the reason code. */
export class DemoFileError extends Error {
  constructor(readonly reason: DemoFailReason) {
    super(reason);
    this.name = 'DemoFileError';
  }
}

/** The first `length` bytes of the file (fewer if it is shorter). */
async function readStart(path: string, length: number): Promise<Buffer> {
  const file = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

export async function isZstdFile(path: string): Promise<boolean> {
  return (await readStart(path, ZSTD_MAGIC.length)).equals(ZSTD_MAGIC);
}

/**
 * Unpacks a Zstandard file to `target`. Stops with INVALID_FILE as soon as more than `maxBytes` came
 * out: a tiny file can unpack to terabytes (zip bomb). Damaged data is INVALID_FILE too.
 */
export async function unpackZstd(source: string, target: string, maxBytes: number): Promise<void> {
  let written = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, done: TransformCallback) {
      written += chunk.length;
      if (written > maxBytes) done(new DemoFileError('INVALID_FILE'));
      else done(null, chunk);
    },
  });
  try {
    await pipeline(createReadStream(source), createZstdDecompress(), limit, createWriteStream(target));
  } catch (error) {
    // Errors from the operating system (e.g. disk full) carry a syscall name. They say nothing about
    // the demo, so they are thrown on and the message is tried again.
    if (error instanceof DemoFileError || (error as NodeJS.ErrnoException).syscall) throw error;
    throw new DemoFileError('INVALID_FILE');
  }
}

/**
 * Checks an unpacked demo before the parser sees it: the header, then the position of the file's
 * closing summary (little-endian int32 at byte 8). CS2 fills that in when the recording is finished,
 * so 0 means it never was, and a position past the end means the file was cut off.
 */
export async function checkDemoFile(path: string): Promise<void> {
  const start = await readStart(path, 12);
  if (!start.subarray(0, DEMO_HEADER.length).equals(DEMO_HEADER)) throw new DemoFileError('INVALID_FILE');
  const summaryAt = start.length === 12 ? start.readInt32LE(8) : 0;
  const { size } = await stat(path);
  if (summaryAt <= 0 || summaryAt >= size) throw new DemoFileError('INCOMPLETE');
}
