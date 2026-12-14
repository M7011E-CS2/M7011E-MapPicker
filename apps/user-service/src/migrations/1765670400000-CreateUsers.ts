import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates user-service's users table (matches users/user.entity.ts).
 * id is the Keycloak `sub` (AGENTS.md rule 9): no names, emails or passwords here.
 */
export class CreateUsers1765670400000 implements MigrationInterface {
  name = 'CreateUsers1765670400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE users (
        id            UUID PRIMARY KEY,
        avatar_key    VARCHAR(255),
        steam64_id    VARCHAR(17),
        consent_given BOOLEAN NOT NULL DEFAULT false,
        created_at    TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE users`);
  }
}
