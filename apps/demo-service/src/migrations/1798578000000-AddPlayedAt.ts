import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds when the match was played. Nullable: older rows don't have it, and the browser may not send it. */
export class AddPlayedAt1798578000000 implements MigrationInterface {
  name = 'AddPlayedAt1798578000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE demo_uploads ADD COLUMN played_at TIMESTAMPTZ NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE demo_uploads DROP COLUMN played_at`);
  }
}
