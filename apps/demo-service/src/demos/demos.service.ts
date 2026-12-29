import { randomUUID } from 'node:crypto';
import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { AuthUser } from 'auth';
import {
  type DemoFailReason,
  type DemoStatus,
  type DemoStatusChangedEvent,
  type DemoUploadedEvent,
  EXCHANGE,
  Events,
} from 'contracts';
import { DataSource, Repository } from 'typeorm';
import { StorageService, UPLOAD_URL_TTL_SECONDS } from '../storage/storage.service.js';
import { DETECT_BYTES, demoKey, isDemoFile } from './demo-file.js';
import { DemoUpload } from './demo-upload.entity.js';
import type { DemoResponse } from './dto/demo.response.js';
import type { UploadUrlResponse } from './dto/upload-url.response.js';
import { chooseModel, estimateSecondsLeft, type QueueAhead, type RegressionFit } from './estimate.js';

/** demo-parser-service's queue for demo.uploaded. Its consumer count = number of parser pods. */
export const PARSER_QUEUE = 'demo-parser-service.demo-uploaded';

/** How long the parser pod count is reused before RabbitMQ is asked again. */
export const WORKERS_CACHE_MS = 10_000;

/**
 * Key of the Postgres advisory lock that serialises POST /api/demos (the quota check).
 * Any fixed number works; it only has to differ from the cleanup job's key.
 */
export const CREATE_LOCK_KEY = 701_100_001;

/**
 * Options for every publish. Without a timeout, publish() waits until RabbitMQ is back, and
 * /complete or the cleanup job would hang with it. After 5 s it throws, which the callers handle.
 */
const PUBLISH_OPTIONS = { persistent: true, timeout: 5000 };

/** playedAt is only believed from 365 days ago up to 5 minutes ahead (a client clock may run fast). */
const PLAYED_AT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const PLAYED_AT_MAX_AHEAD_MS = 5 * 60 * 1000;

/** Upper bound of rows one cleanup step handles per run, so a backlog can't make one run take minutes. */
const CLEANUP_BATCH = 500;

/** Rows are kept this long, then deleted with their file (if any is left). */
const RETENTION_DAYS = 90;

/**
 * A positive number from the environment, or `fallback` when it is not set.
 * Env values are strings, so they are parsed here; a bad value stops the service at startup.
 */
export function positiveNumberSetting(config: ConfigService, key: string, fallback: number): number {
  const raw = config.get<string | number>(key);
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${key} must be a positive number, got "${raw}"`);
  return value;
}

/** The columns a conditional UPDATE/DELETE returns: enough for the side effects that follow. */
interface ChangedRow {
  id: string;
  steam64Id: string;
  sizeBytes: number;
  status: DemoStatus;
  failReason: DemoFailReason | null;
  playedAt: Date | null;
}

/** RETURNING list for every conditional update: camelCase aliases, so rows map 1:1 to ChangedRow. */
const RETURNING = `RETURNING id, steam64_id AS "steam64Id", size_bytes AS "sizeBytes", status, fail_reason AS "failReason", played_at AS "playedAt"`;

/**
 * All demo-service logic: the upload flow, the status/estimate, the status changes caused by
 * the parser's events, and the cleanup steps. The controller, listeners and cleanup job only call in.
 *
 * Concurrency rule (several requests, listeners and pods can act on the same demo at once):
 * a status never changes based on a value read earlier. Every change is ONE conditional
 *   UPDATE … WHERE id = $1 AND status IN (…) RETURNING …
 * and only the caller that gets a row back runs the side effects (publish, delete the file).
 */
@Injectable()
export class DemosService {
  private readonly logger = new Logger(DemosService.name);
  private readonly maxActivePerUser: number;
  private readonly maxTotalBytes: number;
  private readonly estimateDefaults: { fixedMs: number; msPerMb: number };
  private readonly stuckAfterMinutes: number;

  /**
   * In-memory cache of the parser pod count. Losing it on restart only costs one checkQueue,
   * so it is fine for a stateless service (AGENTS.md rule 7).
   */
  private workersCache: { value: number; until: number } | null = null;

  constructor(
    @InjectRepository(DemoUpload) private readonly demos: Repository<DemoUpload>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly amqp: AmqpConnection,
    config: ConfigService,
  ) {
    this.maxActivePerUser = positiveNumberSetting(config, 'DEMO_MAX_ACTIVE_PER_USER', 3);
    this.maxTotalBytes = positiveNumberSetting(config, 'DEMO_MAX_TOTAL_BYTES', 5 * 1024 ** 3);
    this.estimateDefaults = {
      fixedMs: positiveNumberSetting(config, 'DEMO_ESTIMATE_FIXED_MS', 2000),
      msPerMb: positiveNumberSetting(config, 'DEMO_ESTIMATE_MS_PER_MB', 20),
    };
    this.stuckAfterMinutes = positiveNumberSetting(config, 'DEMO_STUCK_AFTER_MINUTES', 120);
  }

  // ---------------------------------------------------------------- HTTP routes

  /**
   * POST /api/demos: check the quota, store a PENDING row, return a signed upload link.
   *
   * Quota under parallel requests: the checks and the INSERT run in one transaction that first
   * takes a transaction-level advisory lock. A second request waits at the lock until the first
   * commits, so it counts the first one's row. The lock is released by COMMIT/ROLLBACK. It is global
   * (not per user) because the total-bytes limit covers all users; creates are short and rare.
   */
  async create(user: AuthUser, sizeBytes: number, playedAt?: string): Promise<UploadUrlResponse> {
    const steam64Id = this.requireSteam64Id(user);
    const id = randomUUID();

    await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1)', [CREATE_LOCK_KEY]);
      const rows: { userActive: number; totalBytes: string }[] = await manager.query(
        `SELECT count(*) FILTER (WHERE steam64_id = $1)::int AS "userActive",
                COALESCE(sum(size_bytes), 0)::text           AS "totalBytes"
           FROM demo_uploads
          WHERE status IN ('PENDING','QUEUED','PROCESSING')`,
        [steam64Id],
      );
      const { userActive, totalBytes } = rows[0];
      if (userActive >= this.maxActivePerUser) {
        throw new HttpException(
          `You already have ${this.maxActivePerUser} demos uploading or in the queue; wait for one to finish`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (Number(totalBytes) + sizeBytes > this.maxTotalBytes) {
        throw new HttpException('The demo queue is full; try again in a few minutes', HttpStatus.TOO_MANY_REQUESTS);
      }
      await manager.insert(DemoUpload, {
        id,
        steam64Id,
        sizeBytes,
        status: 'PENDING',
        playedAt: believablePlayedAt(playedAt),
      });
    });

    // Signing is a local calculation, so it is done after the commit (no lock held while signing).
    const { url, expiresAt } = await this.storage.getSignedUploadUrl(demoKey(steam64Id, id), sizeBytes);
    this.logger.log(`Demo ${id} created`);
    return { demoId: id, uploadUrl: url, expiresAt };
  }

  /** GET /api/demos: the caller's demos, newest first, without the estimate. */
  async list(user: AuthUser, limit: number): Promise<DemoResponse[]> {
    const steam64Id = this.requireSteam64Id(user);
    const rows = await this.demos.find({ where: { steam64Id }, order: { createdAt: 'DESC' }, take: limit });
    return rows.map((row) => toResponse(row));
  }

  /** GET /api/demos/:id: status, plus queue position and estimate while QUEUED/PROCESSING. */
  async get(user: AuthUser, id: string): Promise<DemoResponse> {
    const demo = await this.findOwned(user, id);
    const response = toResponse(demo);
    if ((demo.status === 'QUEUED' || demo.status === 'PROCESSING') && demo.queuedAt) {
      const { queuePosition, estimatedSecondsLeft } = await this.estimate(demo);
      response.queuePosition = queuePosition;
      response.estimatedSecondsLeft = estimatedSecondsLeft;
    }
    return response;
  }

  /**
   * POST /api/demos/:id/complete: the browser says the upload is done.
   * Two calls for the same demo can run at the same moment; the conditional UPDATE picks one winner,
   * and only the winner publishes or deletes. The loser returns the current state (200, no error).
   */
  async complete(user: AuthUser, id: string): Promise<DemoResponse> {
    const demo = await this.findOwned(user, id);
    if (demo.status !== 'PENDING') return toResponse(demo);

    const key = demoKey(demo.steam64Id, demo.id);
    const storedSize = await this.storage.getObjectSize(key);
    if (storedSize === null) throw new ConflictException('The file has not been uploaded yet');

    // Size first: if it is wrong, the file doesn't need to be read.
    const valid = storedSize === demo.sizeBytes && (await isDemoFile(await this.storage.readFirstBytes(key, DETECT_BYTES)));

    const changed = valid
      ? await this.changeStatus(
          `UPDATE demo_uploads SET status = 'QUEUED', queued_at = now()
            WHERE id = $1 AND status = 'PENDING' ${RETURNING}`,
          [id],
        )
      : await this.changeStatus(
          `UPDATE demo_uploads SET status = 'FAILED', fail_reason = 'INVALID_FILE', finished_at = now()
            WHERE id = $1 AND status = 'PENDING' ${RETURNING}`,
          [id],
        );

    if (!changed) {
      // Another request changed it first: report what it is now, do nothing else.
      return toResponse(await this.findOwned(user, id));
    }

    if (changed.status === 'QUEUED') {
      await this.publishUploaded(changed);
    } else {
      this.logger.warn(`Demo ${id} rejected: INVALID_FILE`);
      await this.deleteFile(changed); // only after winning the update
    }
    await this.publishStatusChanged(changed);
    return toResponse(await this.findOwned(user, id));
  }

  // ---------------------------------------------------------------- parser events

  /** demo.processing: QUEUED → PROCESSING. A late or duplicate event changes nothing. */
  async markProcessing(demoId: string, startedAt: Date): Promise<boolean> {
    const changed = await this.changeStatus(
      `UPDATE demo_uploads SET status = 'PROCESSING', parse_started_at = $2
        WHERE id = $1 AND status = 'QUEUED' ${RETURNING}`,
      [demoId, startedAt],
    );
    if (!changed) return false;
    await this.publishStatusChanged(changed);
    return true;
  }

  /** demo.parsed: QUEUED/PROCESSING → PARSED, then the file is no longer needed. */
  async markParsed(demoId: string, jobMs: number): Promise<boolean> {
    const changed = await this.changeStatus(
      `UPDATE demo_uploads SET status = 'PARSED', finished_at = now(), job_ms = $2
        WHERE id = $1 AND status IN ('QUEUED','PROCESSING') ${RETURNING}`,
      [demoId, jobMs],
    );
    if (!changed) return false;
    await this.deleteFile(changed);
    await this.publishStatusChanged(changed);
    return true;
  }

  /** demo.failed: QUEUED/PROCESSING → FAILED with the parser's reason code, then delete the file. */
  async markFailed(demoId: string, reason: DemoFailReason, jobMs: number): Promise<boolean> {
    const changed = await this.changeStatus(
      `UPDATE demo_uploads SET status = 'FAILED', fail_reason = $2, finished_at = now(), job_ms = $3
        WHERE id = $1 AND status IN ('QUEUED','PROCESSING') ${RETURNING}`,
      [demoId, reason, jobMs],
    );
    if (!changed) return false;
    await this.deleteFile(changed);
    await this.publishStatusChanged(changed);
    return true;
  }

  /**
   * player.unlinked (GDPR): delete all of the player's rows and files. No status_changed:
   * the rows are gone. Errors are thrown, so the message is dead-lettered instead of lost.
   */
  async deletePlayer(steam64Id: string): Promise<number> {
    const [rows] = (await this.demos.query(`DELETE FROM demo_uploads WHERE steam64_id = $1 RETURNING id`, [
      steam64Id,
    ])) as [{ id: string }[], number];
    await this.storage.deleteAllWithPrefix(`${steam64Id}/`);
    return rows.length;
  }

  // ---------------------------------------------------------------- cleanup job steps

  /**
   * QUEUED for over a minute without published_at: the publish in /complete failed. Publish again.
   * demo.uploaded may reach the parser twice; its contract says consumers skip a known demoId.
   */
  async resendUnpublished(): Promise<number> {
    const rows: ChangedRow[] = await this.demos.query(
      `SELECT id, steam64_id AS "steam64Id", size_bytes AS "sizeBytes", status, fail_reason AS "failReason",
              played_at AS "playedAt"
         FROM demo_uploads
        WHERE status = 'QUEUED' AND published_at IS NULL AND queued_at < now() - interval '1 minute'
        ORDER BY queued_at
        LIMIT ${CLEANUP_BATCH}`,
    );
    for (const row of rows) await this.publishUploaded(toChangedRow(row));
    return rows.length;
  }

  /**
   * PENDING longer than the link lifetime + 15 min: the upload was abandoned.
   * Conditional DELETE first, so a /complete that wins at the same moment keeps its row and file;
   * then the file of each deleted row (if any was uploaded).
   */
  async removeAbandoned(): Promise<number> {
    const [rows] = (await this.demos.query(
      `DELETE FROM demo_uploads
        WHERE id IN (SELECT id FROM demo_uploads
                      WHERE status = 'PENDING' AND created_at < now() - make_interval(secs => $1)
                      LIMIT ${CLEANUP_BATCH})
          AND status = 'PENDING'
       ${RETURNING}`,
      [UPLOAD_URL_TTL_SECONDS + 15 * 60],
    )) as [ChangedRow[], number];
    for (const row of rows) await this.deleteFile(toChangedRow(row));
    return rows.length;
  }

  /** QUEUED/PROCESSING for longer than DEMO_STUCK_AFTER_MINUTES: the parser lost it. → FAILED/PARSER_ERROR. */
  async failStuck(): Promise<number> {
    const [rows] = (await this.demos.query(
      `UPDATE demo_uploads SET status = 'FAILED', fail_reason = 'PARSER_ERROR', finished_at = now()
        WHERE id IN (SELECT id FROM demo_uploads
                      WHERE status IN ('QUEUED','PROCESSING') AND queued_at < now() - make_interval(secs => $1)
                      LIMIT ${CLEANUP_BATCH})
          AND status IN ('QUEUED','PROCESSING')
       ${RETURNING}`,
      [this.stuckAfterMinutes * 60],
    )) as [ChangedRow[], number];
    for (const raw of rows) {
      const row = toChangedRow(raw);
      this.logger.warn(`Demo ${row.id} stuck in the queue, marked PARSER_ERROR`);
      await this.deleteFile(row);
      await this.publishStatusChanged(row);
    }
    return rows.length;
  }

  /**
   * Rows older than 90 days. The file is deleted too: normally it is already gone, but this also
   * removes a file whose earlier delete failed. Deleting a missing file is not an error.
   */
  async removeExpired(): Promise<number> {
    const [rows] = (await this.demos.query(
      `DELETE FROM demo_uploads
        WHERE id IN (SELECT id FROM demo_uploads
                      WHERE created_at < now() - make_interval(secs => $1)
                      LIMIT ${CLEANUP_BATCH})
       ${RETURNING}`,
      [RETENTION_DAYS * 24 * 60 * 60],
    )) as [ChangedRow[], number];
    for (const row of rows) await this.deleteFile(toChangedRow(row));
    return rows.length;
  }

  // ---------------------------------------------------------------- helpers

  /** The owner is always the caller's Steam64 ID, set by the gateway. A user without one has no demos (409). */
  private requireSteam64Id(user: AuthUser): string {
    if (!user.steam64Id) throw new ConflictException('Link your Steam account before uploading demos');
    return user.steam64Id;
  }

  /** The caller's demo. Another user's demo and a missing one get the same 404 (no existence leak). */
  private async findOwned(user: AuthUser, id: string): Promise<DemoUpload> {
    const steam64Id = this.requireSteam64Id(user);
    const demo = await this.demos.findOneBy({ id, steam64Id });
    if (!demo) throw new NotFoundException('Demo not found');
    return demo;
  }

  /** Runs one conditional UPDATE … RETURNING. The row if this call changed it, null if another one did. */
  private async changeStatus(sql: string, params: unknown[]): Promise<ChangedRow | null> {
    // TypeORM returns [rows, rowCount] for UPDATE/DELETE on Postgres.
    const [rows] = (await this.demos.query(sql, params)) as [ChangedRow[], number];
    return rows.length > 0 ? toChangedRow(rows[0]) : null;
  }

  /**
   * Publishes demo.uploaded (persistent), then records published_at. If publishing fails the row
   * stays QUEUED with published_at NULL and the cleanup job publishes it again: the caller
   * (an HTTP request or the job) does not fail.
   */
  private async publishUploaded(row: ChangedRow): Promise<void> {
    const event: DemoUploadedEvent = {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      demoId: row.id,
      steam64Id: row.steam64Id,
      objectKey: demoKey(row.steam64Id, row.id),
      sizeBytes: row.sizeBytes,
      ...(row.playedAt ? { playedAt: row.playedAt.toISOString() } : {}), // left out when unknown
    };
    try {
      await this.amqp.publish(EXCHANGE, Events.DemoUploaded, event, PUBLISH_OPTIONS);
    } catch (error) {
      this.logger.warn(`demo.uploaded for demo ${row.id} not published, the cleanup job will retry: ${errorName(error)}`);
      return;
    }
    await this.demos.query(`UPDATE demo_uploads SET published_at = now() WHERE id = $1 AND published_at IS NULL`, [row.id]);
    this.logger.log(`demo.uploaded published for demo ${row.id}`);
  }

  /** Only a notification: a failure is logged and ignored (no retry, no rollback). */
  private async publishStatusChanged(row: ChangedRow): Promise<void> {
    const event: DemoStatusChangedEvent = {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      demoId: row.id,
      steam64Id: row.steam64Id,
      status: row.status,
      failReason: row.failReason,
    };
    try {
      await this.amqp.publish(EXCHANGE, Events.DemoStatusChanged, event, PUBLISH_OPTIONS);
    } catch (error) {
      this.logger.warn(`demo.status_changed for demo ${row.id} not published: ${errorName(error)}`);
    }
  }

  /**
   * Deletes the demo's file. A failure is logged, not thrown: the status change already happened,
   * and the 90-day cleanup deletes the file again with the row.
   */
  private async deleteFile(row: ChangedRow): Promise<void> {
    try {
      await this.storage.delete(demoKey(row.steam64Id, row.id));
    } catch (error) {
      this.logger.warn(`File of demo ${row.id} not deleted: ${errorName(error)}`);
    }
  }

  /** queuePosition and estimatedSecondsLeft for a QUEUED/PROCESSING demo. */
  private async estimate(demo: DemoUpload): Promise<{ queuePosition: number; estimatedSecondsLeft: number }> {
    const [fitRows, aheadRows, workers] = await Promise.all([
      this.demos.query(
        `SELECT count(*)::int                        AS "rows",
                regr_intercept(job_ms, size_bytes)   AS intercept,
                regr_slope(job_ms, size_bytes)       AS slope
           FROM (SELECT job_ms, size_bytes FROM demo_uploads
                  WHERE status = 'PARSED' AND job_ms IS NOT NULL
                  ORDER BY finished_at DESC
                  LIMIT 50) recent`,
      ) as Promise<RegressionFit[]>,
      this.demos.query(
        `SELECT count(*)::int                          AS count,
                COALESCE(sum(size_bytes), 0)::float8   AS bytes,
                COALESCE(sum(EXTRACT(EPOCH FROM now() - parse_started_at) * 1000)
                         FILTER (WHERE status = 'PROCESSING' AND parse_started_at IS NOT NULL), 0)::float8
                                                       AS "processingElapsedMs"
           FROM demo_uploads
          WHERE status IN ('QUEUED','PROCESSING') AND queued_at < $1`,
        [demo.queuedAt],
      ) as Promise<QueueAhead[]>,
      this.parserWorkers(),
    ]);

    const ahead = aheadRows[0];
    const ownElapsedMs =
      demo.status === 'PROCESSING' && demo.parseStartedAt ? Math.max(0, Date.now() - demo.parseStartedAt.getTime()) : 0;
    return {
      queuePosition: ahead.count,
      estimatedSecondsLeft: estimateSecondsLeft({
        model: chooseModel(fitRows[0], this.estimateDefaults),
        ahead,
        workers,
        ownSizeBytes: demo.sizeBytes,
        ownElapsedMs,
      }),
    };
  }

  /**
   * Number of parser pods = consumers on the parser's queue. Cached for WORKERS_CACHE_MS.
   * Never fails: any error (no queue, no connection, reconnecting) gives 1, also cached, so an
   * outage doesn't turn every poll into a new channel. checkQueue on a missing queue closes the
   * channel it ran on, so it runs on its own short-lived channel, never the shared one.
   */
  private async parserWorkers(): Promise<number> {
    if (this.workersCache && this.workersCache.until > Date.now()) return this.workersCache.value;

    let workers = 1;
    let channel: { checkQueue(queue: string): Promise<{ consumerCount: number }>; close(): Promise<void> } | undefined;
    try {
      const opened = await this.amqp.connection.createChannel();
      channel = opened;
      const queue = await opened.checkQueue(PARSER_QUEUE);
      workers = Math.max(1, queue.consumerCount);
    } catch (error) {
      this.logger.warn(`Parser queue not readable, estimating with 1 worker: ${errorName(error)}`);
    } finally {
      try {
        await channel?.close();
      } catch {
        // Already closed by RabbitMQ (e.g. after a failed checkQueue): nothing to do.
      }
    }
    this.workersCache = { value: workers, until: Date.now() + WORKERS_CACHE_MS };
    return workers;
  }
}

/**
 * playedAt comes from the browser (the file's modification time), so it is only a hint. A wrong
 * clock must not block the upload: a value outside the limits is dropped, not rejected.
 */
function believablePlayedAt(value: string | undefined): Date | null {
  if (!value) return null;
  const playedAt = new Date(value);
  const ageMs = Date.now() - playedAt.getTime();
  // An unreadable date gives NaN, and every comparison with NaN is false.
  return ageMs >= -PLAYED_AT_MAX_AHEAD_MS && ageMs <= PLAYED_AT_MAX_AGE_MS ? playedAt : null;
}

/** Raw rows give BIGINT as a string; everything else is already the right type. */
function toChangedRow(row: ChangedRow): ChangedRow {
  return { ...row, sizeBytes: Number(row.sizeBytes) };
}

/** Only the fields listed in DemoResponse: never internal ones (publishedAt, jobMs, steam64Id). */
function toResponse(demo: DemoUpload): DemoResponse {
  return {
    id: demo.id,
    status: demo.status,
    failReason: demo.failReason,
    sizeBytes: demo.sizeBytes,
    playedAt: demo.playedAt,
    createdAt: demo.createdAt,
    queuedAt: demo.queuedAt,
    parseStartedAt: demo.parseStartedAt,
    finishedAt: demo.finishedAt,
  };
}

/**
 * Logs carry only the error's name (e.g. "NotFound", "TimeoutError"): a message can contain the
 * object key, which includes the Steam64 ID (AGENTS.md: no personal data in logs).
 */
function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}
