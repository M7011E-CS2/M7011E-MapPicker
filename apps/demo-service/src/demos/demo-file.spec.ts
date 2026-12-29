import { zstdCompressSync } from 'node:zlib';
import { DEMO_HEADER_LENGTH, DETECT_BYTES, MAX_DEMO_BYTES, MIN_DEMO_BYTES, demoKey, isDemoFile, isDemoHeader, isZstd } from './demo-file.js';

describe('demo-file', () => {
  it('size limits are 1 KiB to 500 MiB', () => {
    expect(MIN_DEMO_BYTES).toBe(1024);
    expect(MAX_DEMO_BYTES).toBe(524_288_000);
  });

  describe('demoKey', () => {
    it("puts the demo under the player's folder", () => {
      expect(demoKey('76561198034202275', '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a')).toBe(
        '76561198034202275/0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a.dem',
      );
    });
  });

  describe('isDemoHeader', () => {
    const header = Buffer.from('PBDEMS2\0', 'latin1');

    it('accepts exactly the 8-byte header', () => {
      expect(DEMO_HEADER_LENGTH).toBe(8);
      expect(isDemoHeader(header)).toBe(true);
    });

    it('accepts the header followed by more bytes', () => {
      expect(isDemoHeader(Buffer.concat([header, Buffer.from([1, 2, 3])]))).toBe(true);
    });

    it('accepts a plain Uint8Array (what the S3 client returns)', () => {
      expect(isDemoHeader(new Uint8Array(header))).toBe(true);
    });

    it.each([
      ['empty', Buffer.alloc(0)],
      ['too short', Buffer.from('PBDEMS2', 'latin1')],
      ['CS:GO demo (HL2DEMO)', Buffer.from('HL2DEMO\0', 'latin1')],
      ['no zero byte at the end', Buffer.from('PBDEMS2X', 'latin1')],
      ['lowercase', Buffer.from('pbdems2\0', 'latin1')],
      ['a zip file', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])],
    ])('rejects %s', (_, bytes) => {
      expect(isDemoHeader(bytes)).toBe(false);
    });
  });

  describe('isDemoFile', () => {
    // Pseudo-random bytes hardly compress, so the compressed file is larger than the slice.
    const noise = Buffer.alloc(1024 * 1024);
    for (let i = 0, x = 1; i < noise.length; i++) noise[i] = (x = (x * 48271) % 2147483647) & 0xff;
    const demo = Buffer.concat([Buffer.from('PBDEMS2\0', 'latin1'), noise]);

    it('accepts a plain demo', async () => {
      expect(await isDemoFile(demo.subarray(0, DETECT_BYTES))).toBe(true);
    });

    it('accepts a Zstandard demo from its first 256 KiB only', async () => {
      const packed = zstdCompressSync(demo);
      expect(packed.length).toBeGreaterThan(DETECT_BYTES);
      expect(isZstd(packed)).toBe(true);
      expect(await isDemoFile(packed.subarray(0, DETECT_BYTES))).toBe(true);
    });

    it('accepts a whole Zstandard file smaller than the slice', async () => {
      expect(await isDemoFile(zstdCompressSync(demo.subarray(0, 2000)))).toBe(true);
    });

    it.each([
      ['garbage', Buffer.from('this is not a demo at all')],
      ['an empty file', Buffer.alloc(0)],
      ['a Zstandard file with something else inside', zstdCompressSync(Buffer.from('HL2DEMO\0 and more text'))],
      ['a Zstandard file whose content is shorter than the header', zstdCompressSync(Buffer.from('PBDEMS2'))],
      ['only the Zstandard magic number (slice too short)', Buffer.from([0x28, 0xb5, 0x2f, 0xfd])],
      ['a Zstandard slice that ends before the first block', zstdCompressSync(demo).subarray(0, 12)],
      ['the Zstandard magic number followed by garbage', Buffer.concat([Buffer.from([0x28, 0xb5, 0x2f, 0xfd]), noise.subarray(0, 100)])],
    ])('rejects %s', async (_, bytes) => {
      expect(await isDemoFile(bytes)).toBe(false);
    });
  });
});
