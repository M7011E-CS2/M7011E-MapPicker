import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** How long a signed read link works. Long enough to load the page, short enough to be useless if leaked. */
export const SIGNED_URL_TTL_SECONDS = 15 * 60;

/**
 * The only class that talks to object storage (RustFS locally, any S3-compatible store
 * in the cluster). The bucket is private: nobody can read a file without a signed link.
 *
 * Two clients, because the service and the browser reach storage at different addresses:
 * - `client` uploads and deletes over the internal address (S3_ENDPOINT).
 * - `signer` only builds signed links for the browser (S3_PUBLIC_ENDPOINT). Signing is a
 *   local calculation with the secret key: it makes no network call.
 */
@Injectable()
export class StorageService {
  private readonly client: S3Client;
  private readonly signer: S3Client;
  private readonly bucket: string;

  constructor(config: ConfigService) {
    const region = config.getOrThrow<string>('S3_REGION');
    const credentials = {
      accessKeyId: config.getOrThrow<string>('S3_ACCESS_KEY'),
      secretAccessKey: config.getOrThrow<string>('S3_SECRET_KEY'),
    };
    // forcePathStyle: URLs look like <endpoint>/<bucket>/<key>, which RustFS and MinIO
    // need (AWS's default puts the bucket in the host name instead).
    this.client = new S3Client({
      endpoint: config.getOrThrow<string>('S3_ENDPOINT'),
      region,
      credentials,
      forcePathStyle: true,
    });
    this.signer = new S3Client({
      endpoint: config.getOrThrow<string>('S3_PUBLIC_ENDPOINT'),
      region,
      credentials,
      forcePathStyle: true,
    });
    this.bucket = config.getOrThrow<string>('S3_BUCKET');
  }

  /** Stores a file under `key`, replacing any file with the same key. */
  async upload(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  /** Deletes the file. Deleting a key that does not exist is not an error in S3. */
  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /** A link that lets the browser download this one file for SIGNED_URL_TTL_SECONDS. */
  async getSignedReadUrl(key: string): Promise<string> {
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: SIGNED_URL_TTL_SECONDS,
    });
  }
}
