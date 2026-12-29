import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DemosService, positiveNumberSetting } from './demos.service.js';

/** Key of the Postgres advisory lock that lets one pod at a time run the cleanup. Differs from CREATE_LOCK_KEY. */
export const CLEANUP_LOCK_KEY = 701_100_002;

/**
 * Runs the cleanup steps every DEMO_CLEANUP_INTERVAL_SECONDS (default 60). Scheduling and locking
 * only: what each step does is in DemosService.
 *
 * Several pods: each pod has a timer, but a run starts with pg_try_advisory_lock. Only the pod that
 * gets the lock cleans; the others skip this round. The lock belongs to one database connection
 * (the query runner below), so if the pod dies mid-run, Postgres drops the connection and the lock.
 * Even without the lock nothing would break: every step is a conditional UPDATE/DELETE … RETURNING,
 * so a row is only handled by the run that changed it. The lock just avoids doing the work twice.
 *
 * A plain setInterval instead of @nestjs/schedule: one fixed interval needs no new dependency.
 */
@Injectable()
export class DemoCleanupJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DemoCleanupJob.name);
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | undefined;
  /** This pod is in a run right now: a slow run makes the next tick skip instead of overlapping. */
  private running = false;

  constructor(
    private readonly demos: DemosService,
    @InjectDataSource() private readonly dataSource: DataSource,
    config: ConfigService,
  ) {
    this.intervalMs = positiveNumberSetting(config, 'DEMO_CLEANUP_INTERVAL_SECONDS', 60) * 1000;
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.runOnce(), this.intervalMs);
    this.timer.unref(); // never keeps the process alive on shutdown
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** One cleanup round. Never throws: an error is logged and the next tick tries again. */
  async runOnce(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = (await runner.query('SELECT pg_try_advisory_lock($1) AS locked', [CLEANUP_LOCK_KEY])) as {
        locked: boolean;
      }[];
      if (!locked) return; // another pod is cleaning
      try {
        const resent = await this.demos.resendUnpublished();
        const abandoned = await this.demos.removeAbandoned();
        const stuck = await this.demos.failStuck();
        const expired = await this.demos.removeExpired();
        if (resent + abandoned + stuck + expired > 0) {
          this.logger.log(`Cleanup: ${resent} resent, ${abandoned} abandoned removed, ${stuck} stuck failed, ${expired} expired removed`);
        }
      } finally {
        await runner.query('SELECT pg_advisory_unlock($1)', [CLEANUP_LOCK_KEY]);
      }
    } catch (error) {
      this.logger.error(`Cleanup run failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    } finally {
      await runner.release();
      this.running = false;
    }
  }
}
