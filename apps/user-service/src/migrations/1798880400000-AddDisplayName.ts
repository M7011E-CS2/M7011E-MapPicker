import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The name a user has chosen to show their friends. NULL = not chosen yet: it is only needed for
 * friends. No unique index, because two users may pick the same name.
 * VARCHAR(24) counts characters, not bytes, like the check in UpdateDisplayNameDto.
 */
export class AddDisplayName1798880400000 implements MigrationInterface {
  name = 'AddDisplayName1798880400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE users ADD COLUMN display_name VARCHAR(24)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE users DROP COLUMN display_name`);
  }
}
