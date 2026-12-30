import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the outbox (matches outbox/outbox-event.entity.ts) and fills it with one player.linked
 * for every player who is already linked.
 */
export class CreateOutboxEvents1798664400000 implements MigrationInterface {
  name = 'CreateOutboxEvents1798664400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // seq is the publishing order. created_at can't be: now() is the transaction's start time, so
    // all rows from one transaction share it.
    await queryRunner.query(`
      CREATE TABLE outbox_events (
        id           UUID PRIMARY KEY,
        seq          BIGINT NOT NULL GENERATED ALWAYS AS IDENTITY,
        routing_key  VARCHAR(64) NOT NULL,
        payload      JSONB NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        published_at TIMESTAMPTZ
      )
    `);
    // The relay looks for unpublished rows every 2 seconds. Partial: published rows are not in it,
    // so it stays tiny however many events have been sent.
    await queryRunner.query(`CREATE INDEX outbox_events_unpublished ON outbox_events (seq) WHERE published_at IS NULL`);

    // Backfill: before this release user-service published nothing, so stats-service does not know
    // the players who linked earlier and drops their stats from demos that teammates upload. The
    // relay sends these rows like any other event.
    // - MATERIALIZED: the UUID is generated once per user, so the row's id and the payload's
    //   eventId are the same value.
    // - occurredAt has the format of Date.toISOString(), e.g. 2026-12-30T12:00:00.000Z. now() is
    //   older than any later change by the user, so stats-service (newest occurredAt wins) never
    //   lets this event overwrite a real one.
    await queryRunner.query(`
      WITH linked AS MATERIALIZED (
        SELECT gen_random_uuid() AS event_id, steam64_id
          FROM users
         WHERE consent_given = true AND steam64_id IS NOT NULL
      )
      INSERT INTO outbox_events (id, routing_key, payload)
      SELECT event_id,
             'player.linked',
             jsonb_build_object(
               'eventId', event_id,
               'occurredAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
               'steam64Id', steam64_id
             )
        FROM linked
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE outbox_events`);
  }
}
