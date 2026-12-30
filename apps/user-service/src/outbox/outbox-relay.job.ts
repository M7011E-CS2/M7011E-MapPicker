import { AmqpConnection } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { EXCHANGE } from 'contracts';
import { DataSource, type EntityManager, IsNull, LessThan } from 'typeorm';
import { OutboxEvent } from './outbox-event.entity.js';

/** Key of the Postgres advisory lock that lets one pod at a time publish. Any fixed number works. */
export const RELAY_LOCK_KEY = 701_100_003;

export const RELAY_INTERVAL_MS = 2_000;

/** Upper bound of events per run, so a backlog can't make one run take minutes. */
export const RELAY_BATCH = 100;

/** Published rows are deleted after this: the payloads contain Steam64 IDs (personal data). */
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Without a timeout, publish() waits until RabbitMQ is back and the run would hang with the lock. */
const PUBLISH_OPTIONS = { persistent: true, timeout: 5000 };

/**
 * Publishes the events in the outbox, oldest first, every 2 seconds.
 *
 * At least once, never zero times: published_at is set after RabbitMQ has confirmed the message. If
 * the pod dies in between, the next run sends the same event again with the same eventId. That is
 * safe because consumers are idempotent (AGENTS.md rule 5).
 *
 * Several pods: only the one that gets pg_try_advisory_lock publishes, the others skip the round.
 * Two pods at once could send player.linked before an older player.unlinked. The lock belongs to
 * one database connection (the query runner below), so it disappears if the pod dies.
 *
 * A plain setInterval instead of @nestjs/schedule: one fixed interval needs no new dependency.
 */
@Injectable()
export class OutboxRelayJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayJob.name);
  private timer: NodeJS.Timeout | undefined;
  /** The run in progress on this pod: a slow run makes the next tick skip instead of overlapping. */
  private currentRun: Promise<void> | undefined;
  private stopping = false;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly amqp: AmqpConnection,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.runOnce(), RELAY_INTERVAL_MS);
    this.timer.unref(); // never keeps the process alive on shutdown
  }

  /**
   * No new runs, and wait for the event being published now. Nest closes the RabbitMQ and database
   * connections after this hook, so the run can still mark that event as published.
   */
  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await this.currentRun;
  }

  /** One round. Never throws: an error is logged and the next tick tries again. */
  async runOnce(): Promise<void> {
    if (this.currentRun || this.stopping) return;
    this.currentRun = this.relay();
    await this.currentRun;
    this.currentRun = undefined;
  }

  private async relay(): Promise<void> {
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = (await runner.query('SELECT pg_try_advisory_lock($1) AS locked', [RELAY_LOCK_KEY])) as {
        locked: boolean;
      }[];
      if (!locked) return; // another pod is publishing
      try {
        // First, so old personal data is also removed while RabbitMQ is down.
        await runner.manager.delete(OutboxEvent, { publishedAt: LessThan(new Date(Date.now() - RETENTION_MS)) });
        await this.publishPending(runner.manager);
      } finally {
        await runner.query('SELECT pg_advisory_unlock($1)', [RELAY_LOCK_KEY]);
      }
    } catch (error) {
      this.logger.error(`Outbox run failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    } finally {
      await runner.release();
    }
  }

  private async publishPending(manager: EntityManager): Promise<void> {
    const events = await manager.find(OutboxEvent, {
      where: { publishedAt: IsNull() },
      order: { seq: 'ASC' },
      take: RELAY_BATCH,
    });
    for (const event of events) {
      if (this.stopping) return;
      try {
        await this.amqp.publish(EXCHANGE, event.routingKey, event.payload, PUBLISH_OPTIONS);
      } catch {
        // Stop here instead of trying the next one, to keep the order. The next run starts with this
        // event again. The payload is personal data: log only which event it is.
        this.logger.warn(`Could not publish event ${event.id} (${event.routingKey}), will retry`);
        return;
      }
      await manager.update(OutboxEvent, { id: event.id }, { publishedAt: new Date() });
    }
  }
}
