import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { DemoFileError, checkDemoFile, isZstdFile, unpackZstd } from './demo-file.js';

/** A demo-shaped file: header, position of the closing summary, then `size - 12` bytes. */
function demoBytes(size: number, summaryAt: number, header = 'PBDEMS2\0'): Buffer {
  const file = Buffer.alloc(size);
  file.write(header, 'latin1');
  file.writeInt32LE(summaryAt, 8);
  return file;
}

describe('demo-file', () => {
  let folder: string;
  const write = async (name: string, bytes: Buffer) => {
    const path = join(folder, name);
    await writeFile(path, bytes);
    return path;
  };
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'demo-file-spec-'));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('isZstdFile looks at the first bytes, not at the name', async () => {
    expect(await isZstdFile(await write('a.dem', zstdCompressSync(Buffer.from('x'))))).toBe(true);
    expect(await isZstdFile(await write('b.dem.zst', demoBytes(100, 50)))).toBe(false);
    expect(await isZstdFile(await write('empty', Buffer.alloc(0)))).toBe(false);
  });

  describe('unpackZstd', () => {
    it('unpacks up to exactly the limit', async () => {
      const demo = demoBytes(5000, 4000);
      const target = join(folder, 'out');
      await unpackZstd(await write('in', zstdCompressSync(demo)), target, 5000);
      expect((await readFile(target)).equals(demo)).toBe(true);
    });

    it('stops at the limit (zip bomb): INVALID_FILE, and no more than that on disk', async () => {
      const bomb = await write('bomb', zstdCompressSync(Buffer.alloc(20 * 1024 * 1024)));
      expect((await stat(bomb)).size).toBeLessThan(10_000);
      const target = join(folder, 'out');
      await expect(unpackZstd(bomb, target, 1024 * 1024)).rejects.toMatchObject({ reason: 'INVALID_FILE' });
      expect((await stat(target)).size).toBeLessThanOrEqual(1024 * 1024);
    });

    it('damaged data → INVALID_FILE', async () => {
      const bad = await write('bad', Buffer.concat([Buffer.from([0x28, 0xb5, 0x2f, 0xfd]), Buffer.alloc(500, 0xff)]));
      await expect(unpackZstd(bad, join(folder, 'out'), 1e6)).rejects.toMatchObject({ reason: 'INVALID_FILE' });
    });

    it('a disk problem is not the demo\'s fault: thrown on, not a DemoFileError', async () => {
      const source = await write('in', zstdCompressSync(Buffer.from('x')));
      const error = await unpackZstd(source, join(folder, 'no-such-folder', 'out'), 1e6).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(DemoFileError);
    });
  });

  describe('checkDemoFile', () => {
    it('accepts a complete demo', async () => {
      await expect(checkDemoFile(await write('ok', demoBytes(100, 99)))).resolves.toBeUndefined();
    });

    it.each([
      ['another header', demoBytes(100, 50, 'HL2DEMO\0'), 'INVALID_FILE'],
      ['an empty file', Buffer.alloc(0), 'INVALID_FILE'],
      ['only the header', Buffer.from('PBDEMS2\0', 'latin1'), 'INCOMPLETE'],
      ['a recording that was never finished (0)', demoBytes(100, 0), 'INCOMPLETE'],
      ['a negative position', demoBytes(100, -5), 'INCOMPLETE'],
      ['a file cut off before the summary', demoBytes(100, 100), 'INCOMPLETE'],
    ])('%s → rejected', async (_, bytes, reason) => {
      await expect(checkDemoFile(await write('bad', bytes))).rejects.toMatchObject({ reason });
    });
  });
});
