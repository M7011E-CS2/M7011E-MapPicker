import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import type { ConfigService } from '@nestjs/config';
import { StorageService, UPLOAD_URL_TTL_SECONDS } from './storage.service.js';

const config = {
  S3_ENDPOINT: 'http://rustfs.internal:9000',
  S3_PUBLIC_ENDPOINT: 'https://files.example.com',
  S3_REGION: 'eu-north-1',
  S3_BUCKET: 'cs2-demos',
  S3_ACCESS_KEY: 'test-access-key',
  S3_SECRET_KEY: 'test-secret-key',
};

const KEY = '76561198034202275/0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a.dem';

function makeService(values: Record<string, string> = config) {
  const configService = {
    getOrThrow: (key: string) => {
      if (!(key in values)) throw new Error(`Configuration key "${key}" does not exist`);
      return values[key];
    },
  } as unknown as ConfigService;
  return new StorageService(configService);
}

describe('StorageService', () => {
  let service: StorageService;
  let send: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    service = makeService();
    // Replace the network call of the internal client; no S3 server is needed.
    send = vi.fn().mockResolvedValue({});
    (service as unknown as { client: { send: typeof send } }).client.send = send;
  });

  describe('getSignedUploadUrl', () => {
    it("signs a PUT link on the PUBLIC endpoint, bound to the size and \"don't overwrite\", without a network call", async () => {
      const before = Date.now();
      const { url, expiresAt } = await service.getSignedUploadUrl(KEY, 2048);
      const link = new URL(url);

      expect(link.origin).toBe('https://files.example.com');
      expect(link.pathname).toBe(`/cs2-demos/${KEY}`);
      expect(link.searchParams.get('X-Amz-Expires')).toBe(String(UPLOAD_URL_TTL_SECONDS));
      // The size and If-None-Match are part of the signature: storage rejects a different size or an overwrite.
      expect(link.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;host;if-none-match');
      // No checksum the browser would have to compute.
      expect([...link.searchParams.keys()].some((k) => k.toLowerCase().includes('checksum'))).toBe(false);
      expect(link.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
      expect(url).not.toContain('test-secret-key');
      expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + UPLOAD_URL_TTL_SECONDS * 1000);
      expect(send).not.toHaveBeenCalled();
    });

    it('a different size gives a different signature', async () => {
      const a = new URL((await service.getSignedUploadUrl(KEY, 2048)).url).searchParams.get('X-Amz-Signature');
      const b = new URL((await service.getSignedUploadUrl(KEY, 2049)).url).searchParams.get('X-Amz-Signature');
      expect(a).not.toBe(b);
    });
  });

  describe('getObjectSize', () => {
    it('returns the size from a HEAD request', async () => {
      send.mockResolvedValue({ ContentLength: 2048 });
      await expect(service.getObjectSize(KEY)).resolves.toBe(2048);
      const command = send.mock.calls[0][0] as HeadObjectCommand;
      expect(command).toBeInstanceOf(HeadObjectCommand);
      expect(command.input).toEqual({ Bucket: 'cs2-demos', Key: KEY });
    });

    it.each([
      ['NotFound', { name: 'NotFound', $metadata: { httpStatusCode: 404 } }],
      ['only a 404 status', { name: 'Unknown', $metadata: { httpStatusCode: 404 } }],
    ])('returns null when the file is missing (%s)', async (_, error) => {
      send.mockRejectedValue(error);
      await expect(service.getObjectSize(KEY)).resolves.toBeNull();
    });

    it('rethrows other errors (storage down is not "file missing")', async () => {
      send.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED'), { name: 'Error' }));
      await expect(service.getObjectSize(KEY)).rejects.toThrow('ECONNREFUSED');
    });
  });

  describe('readFirstBytes', () => {
    it('reads only the requested range', async () => {
      const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
      send.mockResolvedValue({ Body: { transformToByteArray: () => Promise.resolve(bytes) } });

      await expect(service.readFirstBytes(KEY, 8)).resolves.toBe(bytes);
      const command = send.mock.calls[0][0] as GetObjectCommand;
      expect(command).toBeInstanceOf(GetObjectCommand);
      expect(command.input).toEqual({ Bucket: 'cs2-demos', Key: KEY, Range: 'bytes=0-7' });
    });

    it('returns no bytes when there is no body', async () => {
      await expect(service.readFirstBytes(KEY, 8)).resolves.toEqual(new Uint8Array());
    });
  });

  it('deletes from the configured bucket', async () => {
    await service.delete(KEY);
    const command = send.mock.calls[0][0] as DeleteObjectCommand;
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toEqual({ Bucket: 'cs2-demos', Key: KEY });
  });

  describe('deleteAllWithPrefix', () => {
    it('lists every page and deletes each file under the prefix', async () => {
      send
        .mockResolvedValueOnce({ Contents: [{ Key: 'p/a.dem' }, { Key: 'p/b.dem' }], IsTruncated: true, NextContinuationToken: 't1' })
        .mockResolvedValueOnce({}) // delete a
        .mockResolvedValueOnce({}) // delete b
        .mockResolvedValueOnce({ Contents: [{ Key: 'p/c.dem' }], IsTruncated: false })
        .mockResolvedValueOnce({}); // delete c

      await service.deleteAllWithPrefix('p/');

      const commands = send.mock.calls.map((call) => call[0] as { input: Record<string, unknown> });
      expect(commands[0]).toBeInstanceOf(ListObjectsV2Command);
      expect(commands[0].input).toEqual({ Bucket: 'cs2-demos', Prefix: 'p/', ContinuationToken: undefined });
      expect(commands[3].input).toEqual({ Bucket: 'cs2-demos', Prefix: 'p/', ContinuationToken: 't1' });
      const deleted = commands.filter((c) => c instanceof DeleteObjectCommand).map((c) => c.input.Key);
      expect(deleted).toEqual(['p/a.dem', 'p/b.dem', 'p/c.dem']);
    });

    it('does nothing for an empty folder', async () => {
      await service.deleteAllWithPrefix('p/');
      expect(send).toHaveBeenCalledTimes(1); // only the list
    });

    it.each(['', '/', '76561198034202275'])('refuses prefix %j (would match too much)', async (prefix) => {
      await expect(service.deleteAllWithPrefix(prefix)).rejects.toThrow('prefix');
      expect(send).not.toHaveBeenCalled();
    });
  });

  it('fails at startup when a setting is missing', () => {
    const { S3_BUCKET: _, ...withoutBucket } = config;
    expect(() => makeService(withoutBucket)).toThrow('S3_BUCKET');
  });
});
