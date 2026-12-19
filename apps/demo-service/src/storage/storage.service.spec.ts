import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import type { ConfigService } from '@nestjs/config';
import { SIGNED_URL_TTL_SECONDS, StorageService } from './storage.service.js';

const config = {
  S3_ENDPOINT: 'http://rustfs.internal:9000',
  S3_PUBLIC_ENDPOINT: 'https://files.example.com',
  S3_REGION: 'eu-north-1',
  S3_BUCKET: 'profile-pictures',
  S3_ACCESS_KEY: 'test-access-key',
  S3_SECRET_KEY: 'test-secret-key',
};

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

  it('uploads to the configured bucket with the content type', async () => {
    const body = Buffer.from('image');
    await service.upload('avatars/u1/a.webp', body, 'image/webp');

    const command = send.mock.calls[0][0] as PutObjectCommand;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toEqual({
      Bucket: 'profile-pictures',
      Key: 'avatars/u1/a.webp',
      Body: body,
      ContentType: 'image/webp',
    });
  });

  it('deletes from the configured bucket', async () => {
    await service.delete('avatars/u1/a.webp');

    const command = send.mock.calls[0][0] as DeleteObjectCommand;
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toEqual({ Bucket: 'profile-pictures', Key: 'avatars/u1/a.webp' });
  });

  it('signs a short-lived read link on the PUBLIC endpoint, without a network call', async () => {
    const url = new URL(await service.getSignedReadUrl('avatars/u1/a.webp'));

    expect(url.origin).toBe('https://files.example.com');
    expect(url.pathname).toBe('/profile-pictures/avatars/u1/a.webp');
    expect(url.searchParams.get('X-Amz-Expires')).toBe(String(SIGNED_URL_TTL_SECONDS));
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    // The secret key itself never appears in the link.
    expect(url.toString()).not.toContain('test-secret-key');
    expect(send).not.toHaveBeenCalled();
  });

  it('fails at startup when a setting is missing', () => {
    const { S3_BUCKET: _, ...withoutBucket } = config;
    expect(() => makeService(withoutBucket)).toThrow('S3_BUCKET');
  });
});
