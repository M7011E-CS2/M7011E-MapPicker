import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One Steam account can only be linked to one MapPick user. The database enforces it,
 * so two requests at the same time can't both claim the same ID (the second gets 409).
 * NULLs don't collide in a unique index, so any number of users can have no ID yet.
 */
export class UniqueSteam64Id1765756800000 implements MigrationInterface {
  name = 'UniqueSteam64Id1765756800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE UNIQUE INDEX users_steam64_id_unique ON users (steam64_id)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX users_steam64_id_unique`);
  }
}
