import { Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq';
import { Injectable, Logger } from '@nestjs/common';
import { DEAD_LETTER_EXCHANGE, EXCHANGE, Events } from 'contracts';
import { PlayerStatsStore } from './player-stats.store.js';
import { isMapWinrateUpdated, isPlayerUnlinked } from './player-stats.validation.js';

/** Logs the eventId of a message that failed validation, if it has one. */
function eventIdOf(event: unknown): string | undefined {
  return (event as { eventId?: string } | null)?.eventId;
}

/**
 * Keeps the Redis copy of players' per-map stats in step with stats-service.
 * Manual ack (AGENTS.md rules 5–6):
 * - success          → write to Redis, then ack (return)
 * - invalid message  → Nack(false): straight to the dead-letter queue, retrying can't fix it
 * - Redis error      → throw → nack → dead-letter queue
 *
 * Both handlers are idempotent: the same event twice leaves the same state.
 * Steam64 IDs are personal data, so they are never logged.
 */
@Injectable()
export class PlayerStatsListener {
  private readonly logger = new Logger(PlayerStatsListener.name);

  constructor(private readonly store: PlayerStatsStore) {}

  /**
   * stats-service publishes the player's FULL per-map totals after every matches.imported.
   * The event has no version field, so occurredAt (as epoch ms) decides which snapshot is
   * newest, as the contract says.
   */
  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.MapWinrateUpdated,
    queue: 'recommendation-service.map-winrate-updated',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  // `unknown`: the payload comes from another service and is only trusted after the check.
  async handleMapWinrateUpdated(event: unknown): Promise<Nack | void> {
    if (!isMapWinrateUpdated(event)) {
      this.logger.warn(`Invalid map_winrate.updated message (event ${eventIdOf(event)}), dead-lettering`);
      return new Nack(false);
    }
    const version = Date.parse(event.occurredAt);
    const stored = await this.store.saveIfNewer(event.steam64Id, version, event.maps);
    // Skipping an older snapshot is normal (out-of-order delivery), so ack it.
    this.logger.log(`map_winrate.updated ${event.eventId}: ${stored ? 'stored' : 'skipped, older'}`);
  }

  /** GDPR (AGENTS.md rule 10): no account uses this Steam64 ID any more, so drop our copy. */
  @RabbitSubscribe({
    exchange: EXCHANGE,
    routingKey: Events.PlayerUnlinked,
    queue: 'recommendation-service.player-unlinked',
    queueOptions: { durable: true, deadLetterExchange: DEAD_LETTER_EXCHANGE },
  })
  async handlePlayerUnlinked(event: unknown): Promise<Nack | void> {
    if (!isPlayerUnlinked(event)) {
      this.logger.warn(`Invalid player.unlinked message (event ${eventIdOf(event)}), dead-lettering`);
      return new Nack(false);
    }
    await this.store.delete(event.steam64Id);
    this.logger.log(`player.unlinked ${event.eventId}: stats deleted`);
  }
}
