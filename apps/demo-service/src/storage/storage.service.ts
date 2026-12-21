import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** How long a signed upload link works: 15 minutes. The cleanup job waits this long + 15 min before removing a PENDING upload. */
export const UPLOAD_URL_TTL_SECONDS = 15 * 60;

/**
 * The only class that talks to object storage (RustFS locally, any S3-compatible store
 * in the cluster). The bucket is private: nothing can be read or written without a signature.
 *
 * Two clients, because the service and the browser reach storage at different addresses:
 * - `client` checks, reads and deletes files over the internal address (S3_ENDPOINT).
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
      // Don't add a checksum to the signed link: the browser can't compute one before uploading.
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
    this.bucket = config.getOrThrow<string>('S3_BUCKET');
  }

  /**
   * A link that lets the browser PUT one file to `key`, for UPLOAD_URL_TTL_SECONDS.
   * Signed headers, so storage rejects anything else:
   * - content-length: the upload must be exactly `sizeBytes` (the size the quota counted).
   * - if-none-match: *: the upload fails if the key already exists, so a link can't overwrite a file.
   * if-none-match stays a header (unhoistable): the browser must send `If-None-Match: *` itself.
   */
  async getSignedUploadUrl(key: string, sizeBytes: number): Promise<{ url: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000);
    const url = await getSignedUrl(
      this.signer,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentLength: sizeBytes, IfNoneMatch: '*' }),
      {
        expiresIn: UPLOAD_URL_TTL_SECONDS,
        signableHeaders: new Set(['host', 'content-length', 'if-none-match']),
        unhoistableHeaders: new Set(['if-none-match']),
      },
    );
    return { url, expiresAt };
  }

  /** The stored file's size in bytes, or null if there is no file under `key`. */
  async getObjectSize(key: string): Promise<number | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return head.ContentLength ?? 0;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  /** The first `length` bytes of the file (fewer if the file is shorter). Reads only those bytes. */
  async readFirstBytes(key: string, length: number): Promise<Uint8Array> {
    const object = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${length - 1}` }),
    );
    return object.Body ? object.Body.transformToByteArray() : new Uint8Array();
  }

  /** Deletes the file. Deleting a key that does not exist is not an error in S3. */
  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /**
   * Deletes every file whose key starts with `prefix` (e.g. "<steam64Id>/").
   * The prefix must end with "/", so a bug can never empty the whole bucket or match
   * another player whose ID starts with the same digits.
   * One DeleteObject per file: a player has few files, and it avoids the checksum that
   * the batch DeleteObjects call requires.
   */
  async deleteAllWithPrefix(prefix: string): Promise<void> {
    if (!prefix.endsWith('/') || prefix === '/') {
      throw new Error('deleteAllWithPrefix needs a folder prefix ending in "/"');
    }
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: continuationToken }),
      );
      for (const object of page.Contents ?? []) {
        if (object.Key) await this.delete(object.Key);
      }
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
  }
}

/** S3 answers a HEAD on a missing key with 404 and no body, so the SDK names the error "NotFound". */
function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
}
