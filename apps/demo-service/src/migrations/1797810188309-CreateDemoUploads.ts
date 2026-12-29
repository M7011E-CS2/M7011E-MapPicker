import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates demo_uploads: one row per uploaded demo, tracking the parse JOB only.
 * status is a Postgres enum: the lifecycle is fixed. Adding a value later needs a new
 * migration with ALTER TYPE demo_status ADD VALUE '…'.
 * TypeORM records applied migrations in the `migrations` table, so this runs once per database.
 * Never edit this file after it has been applied: add a new migration instead.
 */
export class CreateDemoUploads1797810188309 implements MigrationInterface {
  name = 'CreateDemoUploads1797810188309';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE demo_status AS ENUM ('PENDING','QUEUED','PROCESSING','PARSED','FAILED')`,
    );
    await queryRunner.query(`
      CREATE TABLE demo_uploads (
        id               UUID PRIMARY KEY,
        steam64_id       VARCHAR(17) NOT NULL,
        size_bytes       BIGINT      NOT NULL CHECK (size_bytes > 0),
        status           demo_status NOT NULL DEFAULT 'PENDING',
        fail_reason      VARCHAR(32),
        created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        queued_at        TIMESTAMPTZ,
        published_at     TIMESTAMPTZ,
        parse_started_at TIMESTAMPTZ,
        finished_at      TIMESTAMPTZ,
        job_ms           INTEGER
      )
    `);
    // GET /api/demos: the caller's demos, newest first.
    await queryRunner.query(`CREATE INDEX demo_uploads_player ON demo_uploads (steam64_id, created_at DESC)`);
    // The estimate: active demos in queue order. Partial, so finished rows don't make it grow.
    await queryRunner.query(
      `CREATE INDEX demo_uploads_queue ON demo_uploads (queued_at) WHERE status IN ('QUEUED','PROCESSING')`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE demo_uploads`);
    await queryRunner.query(`DROP TYPE demo_status`);
  }
}
