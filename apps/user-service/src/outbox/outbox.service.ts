import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  Events,
  type EventEnvelope,
  type ImportRequestedEvent,
  type PlayerLinkedEvent,
  type PlayerProfileUpdatedEvent,
  type PlayerUnlinkedEvent,
  type UserDeletedEvent,
} from 'contracts';
import type { EntityManager } from 'typeorm';
import { OutboxEvent } from './outbox-event.entity.js';

/** The events user-service publishes, by routing key. */
interface OutboxEvents {
  [Events.PlayerLinked]: PlayerLinkedEvent;
  [Events.PlayerUnlinked]: PlayerUnlinkedEvent;
  [Events.PlayerProfileUpdated]: PlayerProfileUpdatedEvent;
  [Events.ImportRequested]: ImportRequestedEvent;
  [Events.UserDeleted]: UserDeletedEvent;
}

/**
 * Writes events to the outbox_events table. It never publishes: OutboxRelayJob does.
 *
 * Why not publish directly? The database and RabbitMQ can't be changed in one transaction. If the
 * service crashed between "Steam ID removed" and "player.unlinked published", the event would be
 * lost and the other services would keep data they must delete (GDPR). A row in the same
 * transaction as the user change is saved exactly when the change is.
 */
@Injectable()
export class OutboxService {
  /**
   * Adds one event. `manager` must be the transaction's own manager, or the row would be saved even
   * if the transaction is rolled back.
   *
   * Call it after changing the user: by then the transaction holds the row's lock, so occurredAt
   * follows the order of the changes (stats-service lets the newest occurredAt win).
   */
  async add<K extends keyof OutboxEvents>(
    manager: EntityManager,
    routingKey: K,
    payload: Omit<OutboxEvents[K], keyof EventEnvelope>,
  ): Promise<void> {
    const envelope: EventEnvelope = { eventId: randomUUID(), occurredAt: new Date().toISOString() };
    await manager.insert(OutboxEvent, {
      id: envelope.eventId,
      routingKey,
      payload: { ...payload, ...envelope },
    });
  }
}
