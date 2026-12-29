import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type DemoFailedEvent,
  type DemoParsedEvent,
  type DemoProcessingEvent,
  type DemoUploadedEvent,
  EXCHANGE,
  Events,
} from 'contracts';
import { StorageService } from '../storage/storage.service.js';
import { DemoFileError, checkDemoFile, isZstdFile, unpackZstd } from './demo-file.js';
import type { ParseResult } from './demo-reader.js';
import { ParseRunner } from './parse-runner.js';
import { positiveNumberSetting } from './settings.js';

/** Without a timeout, publish() would wait until RabbitMQ is back. After 5 s it throws instead. */
const PUBLISH_OPTIONS = { persistent: true, timeout: 5000 };

/**
 * Handles one demo from download to result.
 *
 * - The demo itself is bad → publishes demo.failed with a reason code.
 * - Storage, RabbitMQ or the disk is in trouble → throws, so the message is delivered again.
 * - The file is gone (demo or player deleted) → publishes nothing. This also makes a repeated
 *   demo.uploaded harmless: demo-service deletes the file once the demo is parsed.
 */
@Injectable()
export class DemoJobService {
  private readonly logger = new Logger(DemoJobService.name);
  private readonly tmpDir: string;
  private readonly maxUnpackedBytes: number;

  constructor(
    private readonly storage: StorageService,
    private readonly runner: ParseRunner,
    private readonly amqp: AmqpConnection,
    config: ConfigService,
  ) {
    this.tmpDir = config.get<string>('TMP_DIR') || '/tmp';
    this.maxUnpackedBytes = positiveNumberSetting(config, 'MAX_UNPACKED_BYTES', 1.5 * 1024 ** 3);
  }

  async run(event: DemoUploadedEvent): Promise<void> {
    const { demoId, steam64Id, objectKey } = event;
    const processing: DemoProcessingEvent = { ...envelope(), demoId };
    await this.amqp.publish(EXCHANGE, Events.DemoProcessing, processing, PUBLISH_OPTIONS);

    const startedAt = Date.now();
    const folder = await mkdtemp(join(this.tmpDir, 'demo-'));
    try {
      const downloaded = join(folder, 'download');
      if (!(await this.storage.download(objectKey, downloaded))) {
        this.logger.log(`Demo ${demoId}: file is gone, skipped`);
        return;
      }
      const result = await this.parse(downloaded, join(folder, 'unpacked'), steam64Id);

      // Deleted while it was being parsed (e.g. the player deleted their account): publish nothing.
      if (!(await this.storage.exists(objectKey))) {
        this.logger.log(`Demo ${demoId}: deleted while parsing, result dropped`);
        return;
      }
      await this.publishResult(event, result, Date.now() - startedAt);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** Unpacks and checks the file, then parses it in the child process. */
  private async parse(downloaded: string, unpacked: string, uploader: string): Promise<ParseResult> {
    try {
      let path = downloaded;
      if (await isZstdFile(downloaded)) {
        await unpackZstd(downloaded, unpacked, this.maxUnpackedBytes);
        await rm(downloaded); // free the disk before parsing
        path = unpacked;
      }
      await checkDemoFile(path);
      return await this.runner.parse(path, uploader);
    } catch (error) {
      if (error instanceof DemoFileError) return { ok: false, reason: error.reason };
      throw error;
    }
  }

  private async publishResult(event: DemoUploadedEvent, result: ParseResult, jobMs: number): Promise<void> {
    const { demoId, steam64Id } = event;
    if (!result.ok) {
      const failed: DemoFailedEvent = { ...envelope(), demoId, steam64Id, jobMs, reason: result.reason };
      await this.amqp.publish(EXCHANGE, Events.DemoFailed, failed, PUBLISH_OPTIONS);
      this.logger.warn(`Demo ${demoId} failed: ${result.reason}`);
      return;
    }
    const parsed: DemoParsedEvent = {
      ...envelope(),
      demoId,
      steam64Id,
      jobMs,
      matchKey: result.matchKey,
      playedAt: event.playedAt ?? event.occurredAt,
      mapName: result.mapName,
      dataSource: result.dataSource,
      players: result.players,
    };
    await this.amqp.publish(EXCHANGE, Events.DemoParsed, parsed, PUBLISH_OPTIONS);
    this.logger.log(`Demo ${demoId} parsed in ${jobMs} ms`);
  }
}

function envelope(): { eventId: string; occurredAt: string } {
  return { eventId: randomUUID(), occurredAt: new Date().toISOString() };
}
