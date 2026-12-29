import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { S3Client } from '@aws-sdk/client-s3';
import type { ConfigService } from '@nestjs/config';
import { StorageService } from './storage.service.js';

const named = (name: string) => Object.assign(new Error(name), { name });

describe('StorageService', () => {
  const config = { getOrThrow: (key: string) => (key === 'S3_ENDPOINT' ? 'http://localhost:9' : key) } as unknown as ConfigService;
  let folder: string;
  let send: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'storage-spec-'));
    send = vi.fn();
    vi.spyOn(S3Client.prototype, 'send').mockImplementation(send as never);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(folder, { recursive: true });
  });

  it('download streams the object to the file', async () => {
    send.mockResolvedValue({ Body: Readable.from([Buffer.from('ab'), Buffer.from('cd')]) });
    const path = join(folder, 'x');
    await expect(new StorageService(config).download('k', path)).resolves.toBe(true);
    expect(await readFile(path, 'latin1')).toBe('abcd');
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'S3_BUCKET', Key: 'k' });
  });

  it('a missing object is an answer: download and exists give false', async () => {
    send.mockRejectedValueOnce(named('NoSuchKey')).mockRejectedValueOnce(named('NotFound'));
    const storage = new StorageService(config);
    await expect(storage.download('k', join(folder, 'x'))).resolves.toBe(false);
    await expect(storage.exists('k')).resolves.toBe(false);
  });

  it('exists: true when HEAD answers', async () => {
    send.mockResolvedValue({});
    await expect(new StorageService(config).exists('k')).resolves.toBe(true);
  });

  it.each(['NoSuchBucket', 'TimeoutError', 'AccessDenied'])('%s is a real error and is thrown', async (name) => {
    send.mockRejectedValue(named(name));
    const storage = new StorageService(config);
    await expect(storage.download('k', join(folder, 'x'))).rejects.toThrow(name);
    await expect(storage.exists('k')).rejects.toThrow(name);
  });
});
