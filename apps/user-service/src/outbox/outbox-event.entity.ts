import type { EventEnvelope } from 'contracts';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** An event waiting to be published, or already published (see OutboxService and OutboxRelayJob). */
@Entity('outbox_events')
export class OutboxEvent {
  @PrimaryColumn('uuid') // = payload.eventId
  id: string;

  /** Publishing order, set by Postgres. A string: BIGINT does not fit in a JavaScript number. */
  @Column({ type: 'bigint', generatedIdentity: 'ALWAYS', insert: false, update: false })
  seq: string;

  @Column({ name: 'routing_key', type: 'varchar', length: 64 })
  routingKey: string;

  /** The full event, exactly as it is published. */
  @Column({ type: 'jsonb' })
  payload: EventEnvelope;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;
}
