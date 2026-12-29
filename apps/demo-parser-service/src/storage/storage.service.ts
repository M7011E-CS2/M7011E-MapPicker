import { createWriteStream } from 'node:fs';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * The only class that talks to object storage. The parser only reads: demo-service deletes a file
 * once it is parsed. "Not there" is a normal answer (the demo or the player was deleted); any other
 * error is thrown, so the message is delivered again.
 */
@Injectable()
export class StorageService {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: ConfigService) {
    this.client = new S3Client({
      endpoint: config.getOrThrow<string>('S3_ENDPOINT'),
      region: config.getOrThrow<string>('S3_REGION'),
      credentials: {
        accessKeyId: config.getOrThrow<string>('S3_ACCESS_KEY'),
        secretAccessKey: config.getOrThrow<string>('S3_SECRET_KEY'),
      },
      forcePathStyle: true, // RustFS and MinIO need <endpoint>/<bucket>/<key>
      // Without these, a storage server that stops answering would block this pod's only slot.
      requestHandler: { connectionTimeout: 5_000, socketTimeout: 60_000 },
    });
    this.bucket = config.getOrThrow<string>('S3_BUCKET');
  }

  /** Streams the object to `path` (never the whole file in memory). False if there is no such object. */
  async download(key: string, path: string): Promise<boolean> {
    try {
      const object = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      await pipeline(object.Body as Readable, createWriteStream(path));
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }
}

/** GET names the error "NoSuchKey"; HEAD has no body, so the SDK calls it "NotFound". A missing bucket is not "not found": that is a wrong configuration. */
function isNotFound(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFound' || name === 'NoSuchKey';
}
