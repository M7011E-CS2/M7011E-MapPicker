import { DEMO_HEADER_LENGTH, MAX_DEMO_BYTES, MIN_DEMO_BYTES, demoKey, isDemoHeader } from './demo-file.js';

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
});
